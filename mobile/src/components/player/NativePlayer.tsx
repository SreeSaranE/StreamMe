import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Reanimated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { driveMediaUrl } from '@shared/api-core';
import { formatEpisodeCode, getUpNext, isEpisode } from '@shared/catalog';
import {
  formatTime,
  getTapSkipZone,
  isInternalAudioPause,
  resumeAt,
  shouldShowUpNextPrompt,
} from '@shared/playback';
import type { DriveToken, Movie, PlaybackSpeed } from '@shared/types';
import { useDownloads } from '@/context/DownloadsContext';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { isNetworkError } from '@/lib/api';
import { PlayerDetails } from './PlayerDetails';
import { SeekBar } from './SeekBar';
import { SubtitleOverlay } from './SubtitleOverlay';
import { TracksModal, type PlayerPicker } from './TracksModal';
import type { AudioChoice, NativePlayerProps } from './types';
import { useFullscreenOrientation } from './useFullscreenOrientation';
import { useMobileSubtitles } from './useMobileSubtitles';
import { useMobileWatchProgress } from './useMobileWatchProgress';
import { useSidecarAudio } from './useSidecarAudio';

const CONTROLS_HIDE_MS = 3500;
const DOUBLE_TAP_MS = 280;
const TOKEN_REFRESH_LEAD_MS = 4 * 60_000;
const TOKEN_REFRESH_RETRY_MS = 30_000;
const TOKEN_FOREGROUND_THRESHOLD_MS = 5 * 60_000;

export function NativePlayer({
  movie,
  movies,
  saved,
  isFavorite,
  prefs,
  onSelectMovie,
  onClose,
}: NativePlayerProps) {
  useKeepAwake();

  const { driveToken, offline, offlineMode, isConnected, refreshDriveToken, toggleFavorite } =
    useLibrary();
  const { getCompletedDownload } = useDownloads();
  const { colors } = usePreferences();
  const insets = useSafeAreaInsets();
  const { width: winWidth } = useWindowDimensions();
  const fullscreen = useFullscreenOrientation();

  const isOffline = offline || !isConnected;
  const completedDownload = getCompletedDownload(movie.drive_file_id);
  const localVideoUri = completedDownload?.videoUri ?? null;
  const [playingLocalUri, setPlayingLocalUri] = useState<string | null>(localVideoUri);
  const isLocalPlayback = Boolean(playingLocalUri);
  const isLocalPlaybackRef = useRef(isLocalPlayback);
  isLocalPlaybackRef.current = isLocalPlayback;

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(movie.duration_seconds ?? 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [speed, setSpeed] = useState<PlaybackSpeed>(prefs.defaultSpeed);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [picker, setPicker] = useState<PlayerPicker | null>(null);
  const [skipHud, setSkipHud] = useState<string | null>(null);
  const [activeToken, setActiveToken] = useState<DriveToken | null>(driveToken);

  const currentTimeRef = useRef(0);
  const durationRef = useRef(movie.duration_seconds ?? 0);
  const isScrubbingRef = useRef(false);
  const pendingSeekRef = useRef<{ target: number; until: number } | null>(null);
  const initialResumeAppliedRef = useRef(false);
  const restoringPositionRef = useRef(false);
  const pendingRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);
  const retriedErrorTokenRef = useRef(false);
  const wasPlayingRef = useRef(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; zone: 'left' | 'center' | 'right' } | null>(null);
  const stageWidthRef = useRef(winWidth);
  const replacingRef = useRef(false);
  const activeTokenRef = useRef<DriveToken | null>(driveToken);
  activeTokenRef.current = activeToken;
  const controlsVisibleRef = useRef(controlsVisible);
  controlsVisibleRef.current = controlsVisible;

  const episodeCode = isEpisode(movie) ? formatEpisodeCode(movie.season, movie.episode) : '';
  const stageTitle =
    isEpisode(movie) && movie.series_name
      ? [movie.series_name, episodeCode, movie.episode_title].filter(Boolean).join(' · ')
      : movie.title;

  const upNext = useMemo(() => {
    const list = getUpNext(movie, movies);
    if (!isOffline) return list;
    return list.filter((item) => Boolean(getCompletedDownload(item.drive_file_id)));
  }, [movie, movies, isOffline, getCompletedDownload]);
  const nextItem = upNext[0] ?? null;
  const nextItemLabel = nextItem
    ? isEpisode(nextItem)
      ? [formatEpisodeCode(nextItem.season, nextItem.episode), nextItem.title]
          .filter(Boolean)
          .join(' · ')
      : nextItem.title
    : '';
  const collectionCount = useMemo(() => {
    if (isEpisode(movie) || !movie.collection_name?.trim()) return 0;
    const key = movie.collection_name.trim().toLowerCase();
    return movies.filter((m) => !isEpisode(m) && m.collection_name?.trim().toLowerCase() === key)
      .length;
  }, [movie, movies]);

  const buildRemoteVideoSource = useCallback(
    (tok: DriveToken | null): VideoSource => {
      if (!tok?.value) return null;
      return {
        uri: driveMediaUrl(movie.drive_file_id),
        headers: { Authorization: `Bearer ${tok.value}` },
        contentType: 'progressive',
        metadata: {
          title: stageTitle,
          artist: movie.series_name || movie.folder || 'StreamMe',
        },
      };
    },
    [movie.drive_file_id, movie.series_name, movie.folder, stageTitle],
  );

  const buildLocalVideoSource = useCallback(
    (uri: string): VideoSource => ({
      uri,
      contentType: 'progressive',
      metadata: {
        title: stageTitle,
        artist: movie.series_name || movie.folder || 'StreamMe',
      },
    }),
    [movie.series_name, movie.folder, stageTitle],
  );

  const buildVideoSource = useCallback(
    (tok: DriveToken | null): VideoSource =>
      playingLocalUri ? buildLocalVideoSource(playingLocalUri) : buildRemoteVideoSource(tok),
    [playingLocalUri, buildLocalVideoSource, buildRemoteVideoSource],
  );

  const initialSourceRef = useRef<VideoSource>(
    localVideoUri
      ? buildLocalVideoSource(localVideoUri)
      : driveToken?.value
        ? buildRemoteVideoSource(driveToken)
        : null,
  );

  const videoPlayer = useVideoPlayer(initialSourceRef.current, (p) => {
    p.timeUpdateEventInterval = 0.25;
    p.playbackRate = prefs.defaultSpeed;
    p.keepScreenOnWhilePlaying = true;
    p.audioMixingMode = 'doNotMix';
    if (initialSourceRef.current) {
      p.play();
    }
  });

  const subtitles = useMobileSubtitles({
    movie,
    autoSubtitles: prefs.autoSubtitles,
    localSubtitles: completedDownload?.subtitles,
    isOffline,
  });

  const audio = useSidecarAudio({
    movie,
    videoPlayer,
    muted: false,
    speed,
    localAudioTracks: completedDownload?.audioTracks,
    isOffline,
    onPlayingChange: setPlaying,
    onError: setError,
  });

  const resetPosition = useCallback(() => {
    pendingSeekRef.current = null;
    currentTimeRef.current = 0;
    setCurrentTime(0);
    try {
      videoPlayer.currentTime = 0;
    } catch {
      // Ignore if player released.
    }
    audio.syncAudioTime(0, true);
  }, [videoPlayer, audio]);

  const progress = useMobileWatchProgress({
    movieId: movie.drive_file_id,
    saved,
    currentTimeRef,
    durationRef,
    restoringPositionRef,
    onResetPosition: resetPosition,
  });

  // Stable refs for listeners so event subscriptions don't churn.
  const audioRef = useRef(audio);
  audioRef.current = audio;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const nextItemRef = useRef(nextItem);
  nextItemRef.current = nextItem;

  const replaceWithFreshToken = useCallback(
    async (
      force: boolean,
      failedToken?: string,
      options?: { silent?: boolean },
    ): Promise<boolean> => {
      if (replacingRef.current) return false;
      replacingRef.current = true;
      const resumeTime = currentTimeRef.current;
      const shouldPlay = wasPlayingRef.current;
      restoringPositionRef.current = true;
      pendingRestoreRef.current = { time: resumeTime, shouldPlay };

      try {
        const nextTok = await refreshDriveToken(force, failedToken);
        setActiveToken(nextTok);
        activeTokenRef.current = nextTok;
        setPlayingLocalUri(null);
        isLocalPlaybackRef.current = false;
        setError('');
        await videoPlayer.replaceAsync(buildRemoteVideoSource(nextTok));
        return true;
      } catch (e) {
        pendingRestoreRef.current = null;
        restoringPositionRef.current = false;
        if (!options?.silent) {
          setError(
            isNetworkError(e)
              ? "You're offline. Download videos to watch offline."
              : e instanceof Error
                ? e.message
                : 'Could not refresh video stream.',
          );
        }
        return false;
      } finally {
        replacingRef.current = false;
      }
    },
    [refreshDriveToken, videoPlayer, buildRemoteVideoSource],
  );

  const replaceRef = useRef(replaceWithFreshToken);
  replaceRef.current = replaceWithFreshToken;

  // Handle download removal while playing that local file.
  useEffect(() => {
    if (!playingLocalUri || localVideoUri) return;
    setPlayingLocalUri(null);
    isLocalPlaybackRef.current = false;
    if (isOffline) {
      try {
        videoPlayer.pause();
      } catch {
        // Ignore if released.
      }
      setError('This download was removed.');
    } else {
      void replaceRef.current(false);
    }
  }, [playingLocalUri, localVideoUri, isOffline, videoPlayer]);

  // If mounted without a cached Drive token (and not playing locally), load one immediately.
  useEffect(() => {
    if (!isLocalPlayback && !initialSourceRef.current) {
      void replaceWithFreshToken(false);
    }
  }, [isLocalPlayback, replaceWithFreshToken]);

  // Schedule proactive Drive token refresh before 1-hour expiry.
  useEffect(() => {
    if (isLocalPlayback || !activeToken?.expiresAt) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = (delayMs: number) => {
      timer = setTimeout(() => {
        void (async () => {
          const ok = await replaceRef.current(true, activeToken.value, { silent: true });
          if (!cancelled && !ok && activeToken.expiresAt - Date.now() > 0) {
            schedule(TOKEN_REFRESH_RETRY_MS);
          }
        })();
      }, delayMs);
    };

    const waitMs = Math.max(5_000, activeToken.expiresAt - Date.now() - TOKEN_REFRESH_LEAD_MS);
    schedule(waitMs);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isLocalPlayback, activeToken?.value, activeToken?.expiresAt]);

  // Refresh token on foreground resume if close to expiry.
  useEffect(() => {
    if (isLocalPlayback) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const tok = activeTokenRef.current;
      if (tok && tok.expiresAt - Date.now() < TOKEN_FOREGROUND_THRESHOLD_MS) {
        void replaceRef.current(true, tok.value, { silent: tok.expiresAt > Date.now() });
      }
    });
    return () => sub.remove();
  }, [isLocalPlayback]);

  // Subscribe to expo-video player events.
  useEffect(() => {
    const subs = [
      videoPlayer.addListener('sourceLoad', (payload) => {
        const dur = Number.isFinite(payload.duration)
          ? payload.duration
          : (movie.duration_seconds ?? 0);
        durationRef.current = dur;
        setDuration(dur);
        audioRef.current.syncNativeTracks(payload.availableAudioTracks, videoPlayer.audioTrack);

        if (pendingRestoreRef.current) {
          const restore = pendingRestoreRef.current;
          pendingRestoreRef.current = null;
          try {
            if (restore.time > 0) {
              pendingSeekRef.current = null;
              videoPlayer.currentTime = restore.time;
              currentTimeRef.current = restore.time;
              setCurrentTime(restore.time);
            }
            const waitingForSidecar =
              Boolean(audioRef.current.activeSidecarAudio) &&
              (audioRef.current.syncStateRef.current.audioBuffering ||
                !audioRef.current.sidecarLoaded);
            if (waitingForSidecar) {
              videoPlayer.pause();
              audioRef.current.applySyncState({
                ...audioRef.current.syncStateRef.current,
                audioBuffering: true,
                resumeAfterAudio: restore.shouldPlay,
              });
            } else {
              if (restore.time > 0) {
                audioRef.current.syncAudioTime(restore.time, true);
              }
              if (restore.shouldPlay) {
                videoPlayer.play();
              } else {
                videoPlayer.pause();
              }
            }
          } catch {
            // Ignore if released.
          }
          restoringPositionRef.current = false;
          progressRef.current.markReady();
          return;
        }

        if (!initialResumeAppliedRef.current) {
          initialResumeAppliedRef.current = true;
          if (prefsRef.current.resumeMode === 'auto') {
            const at = resumeAt(savedRef.current?.position_seconds, dur);
            if (at > 0) {
              try {
                videoPlayer.currentTime = at;
                currentTimeRef.current = at;
                setCurrentTime(at);
              } catch {
                // Ignore if released.
              }
            }
          }
          progressRef.current.markReady();
        }
      }),

      videoPlayer.addListener('statusChange', (payload) => {
        if (payload.status === 'loading') {
          audioRef.current.applySyncState({
            ...audioRef.current.syncStateRef.current,
            videoBuffering: true,
          });
        } else if (payload.status === 'readyToPlay') {
          retriedErrorTokenRef.current = false;
          setError('');
          audioRef.current.applySyncState({
            ...audioRef.current.syncStateRef.current,
            videoBuffering: false,
          });
        } else if (payload.status === 'error') {
          audioRef.current.applySyncState({
            videoBuffering: false,
            audioBuffering: false,
            resumeAfterAudio: false,
          });
          if (!isLocalPlaybackRef.current && !retriedErrorTokenRef.current) {
            retriedErrorTokenRef.current = true;
            void replaceRef.current(true, activeTokenRef.current?.value);
            return;
          }
          setError(
            payload.error?.message ||
              (isLocalPlaybackRef.current
                ? 'Cannot play this downloaded file. Try removing and downloading it again.'
                : 'Cannot play this file. Check codec compatibility or Drive access.'),
          );
        }
      }),

      videoPlayer.addListener('playingChange', (payload) => {
        if (!payload.isPlaying && isInternalAudioPause(audioRef.current.syncStateRef.current)) {
          return;
        }
        setPlaying(payload.isPlaying);
        if (!restoringPositionRef.current) {
          wasPlayingRef.current = payload.isPlaying;
        }
        if (payload.isPlaying) {
          setEnded(false);
          setNextCountdown(null);
          audioRef.current.playSidecarAudio();
        } else {
          audioRef.current.pauseSidecarAudio();
          progressRef.current.save(false);
        }
      }),

      videoPlayer.addListener('timeUpdate', (payload) => {
        if (restoringPositionRef.current || isScrubbingRef.current) return;
        const pendingSeek = pendingSeekRef.current;
        if (pendingSeek) {
          if (
            Date.now() < pendingSeek.until &&
            Math.abs(payload.currentTime - pendingSeek.target) > 1.5
          ) {
            return;
          }
          pendingSeekRef.current = null;
        }
        currentTimeRef.current = payload.currentTime;
        setCurrentTime(payload.currentTime);
        if (Number.isFinite(payload.bufferedPosition) && payload.bufferedPosition >= 0) {
          setBufferedEnd(payload.bufferedPosition);
        }
        progressRef.current.maybePeriodicSave();
      }),

      videoPlayer.addListener('availableAudioTracksChange', (payload) => {
        audioRef.current.syncNativeTracks(payload.availableAudioTracks, videoPlayer.audioTrack);
      }),

      videoPlayer.addListener('audioTrackChange', (payload) => {
        audioRef.current.syncNativeTracks(videoPlayer.availableAudioTracks, payload.audioTrack);
      }),

      videoPlayer.addListener('playToEnd', () => {
        audioRef.current.applySyncState({
          ...audioRef.current.syncStateRef.current,
          audioBuffering: false,
          resumeAfterAudio: false,
        });
        audioRef.current.pauseSidecarAudio();
        progressRef.current.save(true);
        setEnded(true);
        setUpNextDismissed(false);
        setControlsVisible(true);
        if (prefsRef.current.autoPlayNext && nextItemRef.current) {
          setNextCountdown(5);
        }
      }),
    ];

    return () => {
      for (const sub of subs) sub.remove();
    };
  }, [videoPlayer, movie.duration_seconds]);

  // Controls auto-hide logic.
  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    setControlsVisible(true);
    if (!playing || isScrubbing || picker !== null) return;
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
    }, CONTROLS_HIDE_MS);
  }, [clearHideTimer, playing, isScrubbing, picker]);

  useEffect(() => {
    if (!playing || isScrubbing || picker !== null) {
      clearHideTimer();
      setControlsVisible(true);
      return;
    }
    scheduleHide();
    return clearHideTimer;
  }, [playing, isScrubbing, picker, clearHideTimer, scheduleHide]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (skipHudTimerRef.current) clearTimeout(skipHudTimerRef.current);
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, [clearHideTimer]);

  const showSkipHud = useCallback((label: string) => {
    setSkipHud(label);
    if (skipHudTimerRef.current) clearTimeout(skipHudTimerRef.current);
    skipHudTimerRef.current = setTimeout(() => setSkipHud(null), 650);
  }, []);

  const togglePlay = useCallback(() => {
    if (audio.syncStateRef.current.audioBuffering) {
      audio.togglePlayWhileAudioBuffering();
      scheduleHide();
      return;
    }
    try {
      if (videoPlayer.playing) {
        videoPlayer.pause();
      } else {
        if (ended) {
          videoPlayer.currentTime = 0;
          currentTimeRef.current = 0;
          setCurrentTime(0);
          setEnded(false);
          setNextCountdown(null);
        }
        videoPlayer.play();
      }
    } catch {
      // Ignore if released.
    }
    scheduleHide();
  }, [audio, ended, scheduleHide, videoPlayer]);

  const seekTo = useCallback(
    (nextTime: number, options?: { autoPlay?: boolean }) => {
      const dur = durationRef.current;
      const clamped = Math.max(0, dur > 0 ? Math.min(dur, nextTime) : nextTime);
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      if (ended) {
        setEnded(false);
      }
      setNextCountdown(null);
      pendingSeekRef.current = { target: clamped, until: Date.now() + 600 };
      try {
        videoPlayer.currentTime = clamped;
      } catch {
        // Ignore if released.
      }
      audio.syncAudioTime(clamped, true);
      if (options?.autoPlay) {
        wasPlayingRef.current = true;
        if (audio.syncStateRef.current.audioBuffering) {
          audio.applySyncState({
            ...audio.syncStateRef.current,
            resumeAfterAudio: true,
          });
          setPlaying(true);
        } else {
          try {
            videoPlayer.play();
          } catch {
            // Ignore if released.
          }
        }
      }
      progress.save(false);
    },
    [audio, ended, progress, videoPlayer],
  );

  const seekBy = useCallback(
    (delta: number) => {
      seekTo(currentTimeRef.current + delta);
      showSkipHud(delta < 0 ? `−${Math.abs(delta)}s` : `+${delta}s`);
      scheduleHide();
    },
    [scheduleHide, seekTo, showSkipHud],
  );

  const handleStagePress = useCallback(
    (e: GestureResponderEvent) => {
      const zone = getTapSkipZone(e.nativeEvent.locationX, 0, stageWidthRef.current);
      const now = Date.now();
      const prev = lastTapRef.current;

      if (prev && prev.zone === zone && now - prev.time < DOUBLE_TAP_MS && zone !== 'center') {
        lastTapRef.current = null;
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        seekBy(zone === 'left' ? -prefs.skipSeconds : prefs.skipSeconds);
        return;
      }

      lastTapRef.current = { time: now, zone };
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        if (controlsVisibleRef.current) {
          clearHideTimer();
          setControlsVisible(false);
        } else {
          scheduleHide();
        }
      }, DOUBLE_TAP_MS);
    },
    [clearHideTimer, prefs.skipSeconds, scheduleHide, seekBy],
  );

  const handleBack = useCallback(() => {
    if (fullscreen.isFullscreen) {
      fullscreen.exitFullscreen();
      return;
    }
    progress.save(false);
    onClose();
  }, [fullscreen, progress, onClose]);

  const handleSelectNext = useCallback(
    (target: Movie) => {
      progress.save(false);
      onSelectMovie(target);
    },
    [progress, onSelectMovie],
  );

  useEffect(() => {
    if (nextCountdown === null || !nextItem) return;
    if (nextCountdown <= 0) {
      setNextCountdown(null);
      handleSelectNext(nextItem);
      return;
    }
    const timer = setTimeout(() => setNextCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [nextCountdown, nextItem, handleSelectNext]);

  const handleSelectAudio = useCallback(
    (choice: AudioChoice) => {
      audio.selectAudio(choice);
      setPicker(null);
    },
    [audio],
  );

  const handleSelectSubtitle = useCallback(
    (id: string | null) => {
      subtitles.selectSubtitle(id);
      setPicker(null);
    },
    [subtitles],
  );

  const handleSelectSpeed = useCallback(
    (nextSpeed: PlaybackSpeed) => {
      setSpeed(nextSpeed);
      setPicker(null);
    },
    [],
  );

  const handlePressSubtitles = useCallback(() => {
    if (isOffline && subtitles.availableSubtitles.length === 1) {
      subtitles.selectSubtitle(
        subtitles.selectedSubId ? null : subtitles.availableSubtitles[0].id,
      );
      scheduleHide();
      return;
    }
    setPicker('subtitles');
  }, [isOffline, subtitles, scheduleHide]);

  const handleDownloadOnlineSubtitle = useCallback(
    async (candidate: Parameters<typeof subtitles.downloadOnline>[0]) => {
      const ok = await subtitles.downloadOnline(candidate);
      if (ok) {
        setPicker(null);
      }
    },
    [subtitles],
  );

  const handleRetry = useCallback(() => {
    if (isLocalPlayback) {
      setError('');
      try {
        void videoPlayer.replaceAsync(buildVideoSource(null));
      } catch {
        // Ignore if released.
      }
      return;
    }
    retriedErrorTokenRef.current = false;
    setError('');
    void replaceWithFreshToken(true, activeTokenRef.current?.value);
  }, [isLocalPlayback, videoPlayer, buildVideoSource, replaceWithFreshToken]);

  const handleStageLayout = (e: LayoutChangeEvent) => {
    stageWidthRef.current = e.nativeEvent.layout.width;
  };

  const showUpNextOverlay = shouldShowUpNextPrompt(
    currentTime,
    duration,
    Boolean(nextItem),
    upNextDismissed,
    ended,
  );
  const upNextVisible = showUpNextOverlay && Boolean(nextItem);
  const reduceMotion = useReduceMotion();
  const [renderedSkipHud, setRenderedSkipHud] = useState<string | null>(skipHud);
  const renderedSkipHudRef = useRef(renderedSkipHud);
  renderedSkipHudRef.current = renderedSkipHud;
  const controlsOpacity = useSharedValue(controlsVisible ? 1 : 0);
  const skipHudProgress = useSharedValue(skipHud ? 1 : 0);
  const upNextProgress = useSharedValue(upNextVisible ? 1 : 0);

  useEffect(() => {
    cancelAnimation(controlsOpacity);
    const target = controlsVisible ? 1 : 0;
    if (reduceMotion) {
      controlsOpacity.value = target;
      return;
    }
    controlsOpacity.value = withTiming(target, {
      duration: controlsVisible ? 180 : 150,
      easing: controlsVisible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
    });
  }, [controlsVisible, reduceMotion, controlsOpacity]);

  useEffect(() => {
    cancelAnimation(skipHudProgress);
    if (skipHud) {
      setRenderedSkipHud(skipHud);
      if (reduceMotion) {
        skipHudProgress.value = 1;
        return;
      }
      skipHudProgress.value = withTiming(1, {
        duration: 120,
        easing: Easing.out(Easing.cubic),
      });
      return;
    }
    if (!renderedSkipHudRef.current) {
      return;
    }
    if (reduceMotion) {
      skipHudProgress.value = 0;
      setRenderedSkipHud(null);
      return;
    }
    skipHudProgress.value = withTiming(0, {
      duration: 140,
      easing: Easing.in(Easing.cubic),
    });
    const timer = setTimeout(() => setRenderedSkipHud(null), 150);
    return () => clearTimeout(timer);
  }, [skipHud, reduceMotion, skipHudProgress]);

  useEffect(() => {
    cancelAnimation(upNextProgress);
    const target = upNextVisible ? 1 : 0;
    if (reduceMotion) {
      upNextProgress.value = target;
      return;
    }
    upNextProgress.value = withTiming(target, {
      duration: upNextVisible ? 200 : 150,
      easing: upNextVisible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
    });
  }, [upNextVisible, reduceMotion, upNextProgress]);

  useEffect(() => {
    return () => {
      cancelAnimation(controlsOpacity);
      cancelAnimation(skipHudProgress);
      cancelAnimation(upNextProgress);
    };
  }, [controlsOpacity, skipHudProgress, upNextProgress]);

  const controlsAnimatedStyle = useAnimatedStyle(() => ({
    opacity: controlsOpacity.value,
  }));

  const skipHudAnimatedStyle = useAnimatedStyle(() => {
    const p = skipHudProgress.value;
    return {
      opacity: p,
      transform: [{ scale: 0.92 + 0.08 * p }],
    };
  });

  const upNextAnimatedStyle = useAnimatedStyle(() => {
    const p = upNextProgress.value;
    return {
      opacity: p,
      transform: [{ translateY: (1 - p) * 12 }],
    };
  });

  const stageHeight = Math.round((winWidth * 9) / 16);

  return (
    <View style={[styles.root, !fullscreen.isFullscreen ? { paddingTop: insets.top } : null]}>
      <StatusBar hidden={fullscreen.isFullscreen} style="light" />

      <View
        onLayout={handleStageLayout}
        style={[
          styles.stage,
          fullscreen.isFullscreen
            ? styles.stageFs
            : { width: '100%', height: stageHeight },
        ]}
      >
        <VideoView
          player={videoPlayer}
          style={StyleSheet.absoluteFill}
          nativeControls={false}
          contentFit="contain"
          fullscreenOptions={{ enable: false }}
        />

        {/* Tap / Double-tap layer */}
        <Pressable style={StyleSheet.absoluteFill} onPress={handleStagePress} />

        {/* Subtitles overlay */}
        <SubtitleOverlay
          cues={subtitles.cues}
          currentTime={currentTime}
          subtitleSize={prefs.subtitleSize}
          controlsVisible={controlsVisible}
          isFullscreen={fullscreen.isFullscreen}
        />

        {/* Buffering indicator */}
        {audio.buffering && !error ? (
          <View pointerEvents="none" style={styles.centerOverlay}>
            <ActivityIndicator size="large" color="#ffffff" />
          </View>
        ) : null}

        {/* Skip feedback HUD */}
        {renderedSkipHud ? (
          <Reanimated.View pointerEvents="none" style={[styles.hudWrap, skipHudAnimatedStyle]}>
            <View style={styles.hudPill}>
              <Text style={styles.hudText}>{renderedSkipHud}</Text>
            </View>
          </Reanimated.View>
        ) : null}

        {/* Controls overlay */}
        <Reanimated.View
          pointerEvents={controlsVisible ? 'box-none' : 'none'}
          accessibilityElementsHidden={!controlsVisible}
          importantForAccessibility={controlsVisible ? 'auto' : 'no-hide-descendants'}
          style={[styles.controlsOverlay, controlsAnimatedStyle]}
        >
            {/* Top bar */}
            <View
              style={[
                styles.topBar,
                fullscreen.isFullscreen
                  ? {
                      paddingLeft: Math.max(20, insets.left),
                      paddingRight: Math.max(20, insets.right),
                      paddingTop: Math.max(14, insets.top),
                    }
                  : null,
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={fullscreen.isFullscreen ? 'Exit fullscreen' : 'Back'}
                hitSlop={8}
                onPress={handleBack}
                style={styles.stageBtn}
              >
                <Ionicons name="chevron-back" size={22} color="#ffffff" />
              </Pressable>

              <Text style={styles.stageTitle} numberOfLines={1}>
                {stageTitle}
              </Text>
            </View>

            {/* Center transport */}
            {!audio.buffering ? (
              <View pointerEvents="box-none" style={styles.centerControls}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Back ${prefs.skipSeconds} seconds`}
                  hitSlop={8}
                  onPress={() => seekBy(-prefs.skipSeconds)}
                  style={styles.skipBtn}
                >
                  <Ionicons name="play-back" size={20} color="#ffffff" />
                  <Text style={styles.skipLabel}>{prefs.skipSeconds}</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={playing ? 'Pause' : 'Play'}
                  onPress={togglePlay}
                  style={styles.playBtn}
                >
                  <Ionicons name={playing ? 'pause' : 'play'} size={30} color="#ffffff" />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Forward ${prefs.skipSeconds} seconds`}
                  hitSlop={8}
                  onPress={() => seekBy(prefs.skipSeconds)}
                  style={styles.skipBtn}
                >
                  <Ionicons name="play-forward" size={20} color="#ffffff" />
                  <Text style={styles.skipLabel}>{prefs.skipSeconds}</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Bottom bar */}
            <View
              style={[
                styles.bottomBar,
                fullscreen.isFullscreen
                  ? {
                      paddingLeft: Math.max(20, insets.left),
                      paddingRight: Math.max(20, insets.right),
                      paddingBottom: Math.max(14, insets.bottom),
                    }
                  : null,
              ]}
            >
              <View style={styles.bottomMetaRow}>
                <Text style={styles.timeText}>
                  {formatTime(currentTime)}
                  <Text style={styles.timeMuted}> / {formatTime(duration)}</Text>
                </Text>

                <View style={styles.bottomRight}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Playback speed"
                    hitSlop={6}
                    onPress={() => setPicker('speed')}
                    style={[styles.pillBtn, speed !== 1 ? styles.pillBtnActive : null]}
                  >
                    <Text
                      style={[
                        styles.pillBtnText,
                        speed !== 1 ? styles.pillBtnTextActive : null,
                      ]}
                    >
                      {speed}x
                    </Text>
                  </Pressable>

                  {subtitles.availableSubtitles.length > 0 || !isOffline ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Subtitles"
                      hitSlop={6}
                      onPress={handlePressSubtitles}
                      style={[
                        styles.pillBtn,
                        subtitles.selectedSubId ? styles.pillBtnActive : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.pillBtnText,
                          subtitles.selectedSubId ? styles.pillBtnTextActive : null,
                        ]}
                      >
                        CC
                      </Text>
                    </Pressable>
                  ) : null}

                  {audio.audioChoices.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Audio track"
                      hitSlop={6}
                      onPress={() => setPicker('audio')}
                      style={styles.stageBtn}
                    >
                      <Ionicons name="headset-outline" size={18} color="#ffffff" />
                    </Pressable>
                  ) : null}

                  {nextItem ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Next: ${nextItemLabel}`}
                      hitSlop={6}
                      onPress={() => handleSelectNext(nextItem)}
                      style={styles.stageBtn}
                    >
                      <Ionicons name="play-skip-forward" size={19} color="#ffffff" />
                    </Pressable>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      fullscreen.isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'
                    }
                    hitSlop={6}
                    onPress={() => {
                      fullscreen.toggleFullscreen();
                      scheduleHide();
                    }}
                    style={styles.stageBtn}
                  >
                    <Ionicons
                      name={fullscreen.isFullscreen ? 'contract' : 'expand'}
                      size={19}
                      color="#ffffff"
                    />
                  </Pressable>
                </View>
              </View>

              <SeekBar
                currentTime={currentTime}
                duration={duration}
                bufferedEnd={bufferedEnd}
                onScrubStart={() => {
                  isScrubbingRef.current = true;
                  setIsScrubbing(true);
                  clearHideTimer();
                }}
                onScrubChange={(t) => setCurrentTime(t)}
                onSeekTo={(t) => seekTo(t, { autoPlay: true })}
                onScrubEnd={(didSeek) => {
                  isScrubbingRef.current = false;
                  setIsScrubbing(false);
                  if (!didSeek) {
                    setCurrentTime(currentTimeRef.current);
                  }
                  scheduleHide();
                }}
              />
            </View>
        </Reanimated.View>

        {/* Up Next overlay */}
        {nextItem ? (
          <Reanimated.View
            pointerEvents={upNextVisible ? 'auto' : 'none'}
            accessibilityElementsHidden={!upNextVisible}
            importantForAccessibility={upNextVisible ? 'auto' : 'no-hide-descendants'}
            style={[
              styles.upNextOverlay,
              fullscreen.isFullscreen
                ? {
                    right: Math.max(12, insets.right),
                    bottom: Math.max(72, insets.bottom + 64),
                  }
                : null,
              upNextAnimatedStyle,
            ]}
          >
            <View style={styles.upNextCard}>
              <Text style={styles.upNextLabel} numberOfLines={1}>
                {nextCountdown !== null ? `Up next in ${nextCountdown}s` : 'Up next'}
              </Text>
              <Text style={styles.upNextName} numberOfLines={1}>
                {nextItemLabel}
              </Text>
              <View style={styles.upNextBtns}>
                <Pressable
                  onPress={() => handleSelectNext(nextItem)}
                  style={styles.upNextPlay}
                >
                  <Text style={styles.upNextPlayText}>Play next</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setUpNextDismissed(true);
                    setNextCountdown(null);
                  }}
                  style={styles.upNextDismiss}
                >
                  <Text style={styles.upNextDismissText}>Dismiss</Text>
                </Pressable>
              </View>
            </View>
          </Reanimated.View>
        ) : null}
      </View>

      {!fullscreen.isFullscreen ? (
        <View style={[styles.detailsWrap, { backgroundColor: colors.bg }]}>
          <PlayerDetails
            movie={movie}
            duration={duration}
            episodeCode={episodeCode}
            collectionCount={collectionCount}
            saved={saved}
            isFavorite={isFavorite}
            error={error}
            saveError={progress.saveError}
            upNext={upNext}
            onRetry={error ? handleRetry : undefined}
            onFavorite={offlineMode ? undefined : () => void toggleFavorite(movie)}
            onMarkWatched={progress.handleMarkWatched}
            onSelectNext={handleSelectNext}
          />
        </View>
      ) : null}

      <TracksModal
        movieId={movie.drive_file_id}
        picker={picker}
        audioChoices={audio.audioChoices}
        selectedAudioKey={audio.selectedAudioKey}
        availableSubtitles={subtitles.availableSubtitles}
        selectedSubId={subtitles.selectedSubId}
        speed={speed}
        isOffline={isOffline}
        searchLang={subtitles.searchLang}
        searchingSubtitles={subtitles.searching}
        autoFetchingSubtitles={subtitles.autoFetching}
        downloadingSubId={subtitles.downloadingSubId}
        onlineCandidates={subtitles.onlineCandidates}
        onlineConfigured={subtitles.onlineConfigured}
        onlineSearched={subtitles.onlineSearched}
        onlineError={subtitles.onlineError}
        onSelectAudio={handleSelectAudio}
        onSelectSubtitle={handleSelectSubtitle}
        onSelectSpeed={handleSelectSpeed}
        onSearchLangChange={subtitles.setSearchLang}
        onSearchOnline={(lang, query) => void subtitles.searchOnline(lang, query)}
        onDownloadOnline={(candidate) => void handleDownloadOnlineSubtitle(candidate)}
        onDeleteOnline={(track) => void subtitles.deleteOnline(track)}
        onClose={() => setPicker(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  stage: {
    backgroundColor: '#000000',
    position: 'relative',
    overflow: 'hidden',
  },
  stageFs: {
    flex: 1,
    width: '100%',
  },
  detailsWrap: {
    flex: 1,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudPill: {
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
  },
  hudText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  controlsOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.34)',
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 6,
  },
  stageTitle: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  stageBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtn: {
    height: 26,
    paddingHorizontal: 7,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtnActive: {
    backgroundColor: '#ffffff',
    borderColor: '#ffffff',
  },
  pillBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
  },
  pillBtnTextActive: {
    color: '#000000',
  },
  centerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 32,
  },
  playBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    width: 44,
    height: 44,
  },
  skipLabel: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '600',
  },
  bottomBar: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 2,
  },
  bottomMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  timeMuted: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontWeight: '400',
  },
  bottomRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  upNextOverlay: {
    position: 'absolute',
    right: 12,
    bottom: 72,
    maxWidth: 260,
  },
  upNextCard: {
    backgroundColor: 'rgba(15, 15, 15, 0.9)',
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    gap: 6,
  },
  upNextLabel: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 11,
    fontWeight: '500',
  },
  upNextName: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  upNextBtns: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  upNextPlay: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  upNextPlayText: {
    color: '#000000',
    fontSize: 12,
    fontWeight: '600',
  },
  upNextDismiss: {
    borderColor: 'rgba(255,255,255,0.35)',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  upNextDismissText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '500',
  },
});
