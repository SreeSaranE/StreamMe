import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  driveUrl,
  posterSrc,
  saveProgress,
  type AudioTrackOption,
  type Movie,
  type Progress,
} from '../api.ts';
import { formatEpisodeCode, getUpNext, isEpisode } from '../catalog.ts';
import {
  computeScrubPosition,
  formatDuration,
  formatNativeAudioLabel,
  formatTime,
  getTapSkipZone,
  initialAudioSyncState,
  isFinished,
  isInternalAudioPause,
  isPlayerBuffering,
  isTouchPointer,
  onAudioError,
  onAudioReady,
  onAudioWaiting,
  onSelectDefaultAudio,
  onSelectSidecarAudio,
  onTogglePlayWhileAudioBuffering,
  resolveSubtitles,
  resolveVideoSurfaceTap,
  resumeAt,
  shouldShowUpNextPrompt,
  srtToVtt,
  stepVolume,
  type AudioSyncState,
  type TapSkipZone,
} from '../playback.ts';
import type { PlaybackSpeed, Preferences } from '../preferences.ts';
import { Link, routePath } from '../router.tsx';
import { Icon } from './Icons.tsx';

interface NativeAudioTrack {
  id: string;
  kind: string;
  label: string;
  language: string;
  enabled: boolean;
}

interface NativeAudioTrackList {
  readonly length: number;
  readonly [index: number]: NativeAudioTrack;
  addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

interface WebkitVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  readonly audioTracks?: NativeAudioTrackList;
}

interface NativeAudioOption {
  index: number;
  label: string;
  enabled: boolean;
}

type AudioChoice =
  | { key: 'default'; label: string; kind: 'default' }
  | { key: string; label: string; kind: 'native'; nativeIndex: number }
  | { key: string; label: string; kind: 'sidecar'; track: AudioTrackOption };

interface PlayerProps {
  movie: Movie;
  movies: Movie[];
  saved?: Progress;
  isFavorite: boolean;
  prefs: Preferences;
  onProgress: (p: Progress) => void;
  onClearProgress: (driveFileId: string) => void;
  onFavorite: (m: Movie) => void;
  onSelectMovie: (m: Movie) => void;
  onClose: () => void;
}

const SPEEDS: PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];

export default function Player({
  movie,
  movies,
  saved,
  isFavorite,
  prefs,
  onProgress,
  onClearProgress,
  onFavorite,
  onSelectMovie,
  onClose,
}: PlayerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<WebkitVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  // Stays false until metadata/resume seek completes so 0:00 never overwrites saved progress.
  const readyRef = useRef(false);
  const lastSaveRef = useRef(0);
  const lastSubIdRef = useRef<string | null>(null);
  const hideTimerRef = useRef<number | undefined>(undefined);
  const tapTimerRef = useRef<number | undefined>(undefined);
  const skipHudTimerRef = useRef<number | undefined>(undefined);
  const volHudTimerRef = useRef<number | undefined>(undefined);
  const lastTouchTapRef = useRef<{ time: number; zone: TapSkipZone }>({ time: 0, zone: 'center' });
  const syncStateRef = useRef<AudioSyncState>(initialAudioSyncState());
  const lastPointerTypeRef = useRef<string>('mouse');
  const mountedRef = useRef(true);

  const availableSubtitles = useMemo(() => resolveSubtitles(movie), [movie]);
  const sidecarAudioTracks = useMemo(() => movie.audio_tracks ?? [], [movie.audio_tracks]);

  const [subtitleUrl, setSubtitleUrl] = useState('');
  const [selectedSubId, setSelectedSubId] = useState<string | null>(() =>
    prefs.autoSubtitles && availableSubtitles[0] ? availableSubtitles[0].id : null,
  );
  const [nativeAudioTracks, setNativeAudioTracks] = useState<NativeAudioOption[]>([]);
  const [selectedAudioKey, setSelectedAudioKey] = useState<string>('default');
  const [tracksMenuOpen, setTracksMenuOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(movie.duration_seconds ?? 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(prefs.defaultSpeed);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [touchMode, setTouchMode] = useState<boolean>(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches),
  );
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [scrubTip, setScrubTip] = useState<{ pct: number; time: number } | null>(null);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [skipHud, setSkipHud] = useState<{ side: 'left' | 'right'; seconds: number } | null>(null);
  const [volHud, setVolHud] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);

  const audioChoices = useMemo<AudioChoice[]>(() => {
    const choices: AudioChoice[] = [];
    if (nativeAudioTracks.length > 1) {
      for (const t of nativeAudioTracks) {
        choices.push({
          key: `native:${t.index}`,
          label: t.label,
          kind: 'native',
          nativeIndex: t.index,
        });
      }
    } else if (sidecarAudioTracks.length > 0) {
      choices.push({ key: 'default', label: 'Default', kind: 'default' });
    }
    for (const track of sidecarAudioTracks) {
      choices.push({
        key: `sidecar:${track.id}`,
        label: track.label,
        kind: 'sidecar',
        track,
      });
    }
    return choices;
  }, [nativeAudioTracks, sidecarAudioTracks]);

  const activeSidecarAudio = useMemo(() => {
    if (!selectedAudioKey.startsWith('sidecar:')) return null;
    const id = selectedAudioKey.slice('sidecar:'.length);
    return sidecarAudioTracks.find((t) => t.id === id) ?? null;
  }, [selectedAudioKey, sidecarAudioTracks]);

  const activeSub = useMemo(
    () => availableSubtitles.find((s) => s.id === selectedSubId) ?? null,
    [availableSubtitles, selectedSubId],
  );

  const upNext = useMemo(() => getUpNext(movie, movies), [movies, movie]);
  const nextItem = upNext[0] ?? null;
  const nextItemLabel = nextItem
    ? isEpisode(nextItem)
      ? [formatEpisodeCode(nextItem.season, nextItem.episode), nextItem.title]
          .filter(Boolean)
          .join(' · ')
      : nextItem.title
    : '';
  const episodeCode = isEpisode(movie) ? formatEpisodeCode(movie.season, movie.episode) : '';
  const collectionCount = useMemo(() => {
    if (isEpisode(movie) || !movie.collection_name?.trim()) return 0;
    const key = movie.collection_name.trim().toLowerCase();
    return movies.filter((m) => !isEpisode(m) && m.collection_name?.trim().toLowerCase() === key).length;
  }, [movie, movies]);
  const stageTitle =
    isEpisode(movie) && movie.series_name
      ? [movie.series_name, episodeCode, movie.episode_title].filter(Boolean).join(' · ')
      : movie.title;

  const menuOpen = speedMenuOpen || tracksMenuOpen;

  const applySyncState = useCallback((next: AudioSyncState) => {
    syncStateRef.current = next;
    setBuffering(isPlayerBuffering(next));
  }, []);

  const readNativeAudioTracks = useCallback((video: WebkitVideoElement | null) => {
    const list = video?.audioTracks;
    if (!list || list.length === 0) return [];
    const items: NativeAudioOption[] = [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      items.push({
        index: i,
        label: formatNativeAudioLabel(t.label, t.language, i),
        enabled: Boolean(t.enabled),
      });
    }
    return items;
  }, []);

  useEffect(() => {
    readyRef.current = false;
    lastSaveRef.current = 0;
    const initialSub = prefs.autoSubtitles && availableSubtitles[0] ? availableSubtitles[0].id : null;
    lastSubIdRef.current = availableSubtitles[0]?.id ?? null;
    setError('');
    setSaveError('');
    setSubtitleUrl('');
    setSelectedSubId(initialSub);
    setNativeAudioTracks([]);
    setSelectedAudioKey('default');
    setTracksMenuOpen(false);
    setCurrentTime(0);
    setDuration(movie.duration_seconds ?? 0);
    setBufferedEnd(0);
    applySyncState(initialAudioSyncState());
    setSpeed(prefs.defaultSpeed);
    setSpeedMenuOpen(false);
    setControlsVisible(true);
    setIsScrubbing(false);
    setScrubTip(null);
    setEnded(false);
    setUpNextDismissed(false);
    setNextCountdown(null);
    setSkipHud(null);
    setVolHud(null);
    window.clearTimeout(tapTimerRef.current);
    window.clearTimeout(skipHudTimerRef.current);
    window.clearTimeout(volHudTimerRef.current);
    lastTouchTapRef.current = { time: 0, zone: 'center' };
  }, [
    movie.drive_file_id,
    movie.duration_seconds,
    availableSubtitles,
    prefs.autoSubtitles,
    prefs.defaultSpeed,
    applySyncState,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(tapTimerRef.current);
      window.clearTimeout(skipHudTimerRef.current);
      window.clearTimeout(volHudTimerRef.current);
    };
  }, []);

  const save = useCallback(
    (forceCompleted = false, keepalive = false) => {
      const v = videoRef.current;
      if (!v || !readyRef.current || !Number.isFinite(v.duration) || v.duration <= 0) return;
      if (!forceCompleted && v.currentTime < 1) return;
      lastSaveRef.current = Date.now();
      const pos = forceCompleted ? v.duration : v.currentTime;
      const row: Progress = {
        drive_file_id: movie.drive_file_id,
        position_seconds: pos,
        duration_seconds: v.duration,
        completed: forceCompleted ? true : isFinished(pos, v.duration),
        updated_at: new Date().toISOString(),
      };
      onProgress(row);
      saveProgress(row, { keepalive }).then(
        () => {
          if (mountedRef.current) setSaveError('');
        },
        (err) => {
          console.error('Failed to save watch progress:', err);
          lastSaveRef.current = 0;
          if (mountedRef.current && !keepalive) {
            setSaveError(
              forceCompleted
                ? 'Could not mark as watched. Please try again.'
                : 'Could not save watch progress. Will retry automatically.',
            );
          }
        },
      );
    },
    [movie.drive_file_id, onProgress],
  );

  const saveRef = useRef(save);
  saveRef.current = save;

  const scheduleHide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    const v = videoRef.current;
    if (v && !v.paused && !menuOpen && !isScrubbing) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, touchMode ? 3200 : 2400);
    }
  }, [isScrubbing, menuOpen, touchMode]);

  const hideControlsNow = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    setControlsVisible(false);
  }, []);

  useEffect(() => {
    scheduleHide();
    return () => window.clearTimeout(hideTimerRef.current);
  }, [playing, menuOpen, isScrubbing, scheduleHide]);

  useEffect(() => {
    if (!isScrubbing) return;
    const endScrub = () => {
      setIsScrubbing(false);
      setScrubTip(null);
      scheduleHide();
    };
    window.addEventListener('pointerup', endScrub);
    window.addEventListener('pointercancel', endScrub);
    return () => {
      window.removeEventListener('pointerup', endScrub);
      window.removeEventListener('pointercancel', endScrub);
    };
  }, [isScrubbing, scheduleHide]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') saveRef.current(false, true);
    };
    const onPageHide = () => {
      saveRef.current(false, true);
    };
    const videoEl = videoRef.current;
    const audioEl = audioRef.current;
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      videoEl?.pause();
      audioEl?.pause();
    };
  }, [movie.drive_file_id]);

  // Listen for native audioTracks changes (Safari).
  useEffect(() => {
    const v = videoRef.current;
    const list = v?.audioTracks;
    if (!list?.addEventListener) return;
    const syncNative = () => setNativeAudioTracks(readNativeAudioTracks(v));
    list.addEventListener('change', syncNative);
    list.addEventListener('addtrack', syncNative);
    list.addEventListener('removetrack', syncNative);
    return () => {
      list.removeEventListener?.('change', syncNative);
      list.removeEventListener?.('addtrack', syncNative);
      list.removeEventListener?.('removetrack', syncNative);
    };
  }, [movie.drive_file_id, nativeAudioTracks.length, readNativeAudioTracks]);

  // Keep <video> muted while sidecar <audio> drives audio output, and sync volume/speed.
  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      v.muted = activeSidecarAudio ? true : muted;
      v.volume = volume;
      v.playbackRate = speed;
    }
    const a = audioRef.current;
    if (a) {
      a.muted = muted;
      a.volume = volume;
      a.playbackRate = speed;
    }
  }, [activeSidecarAudio, muted, volume, speed]);

  // Fetch only the currently selected subtitle track.
  useEffect(() => {
    if (!selectedSubId) {
      setSubtitleUrl('');
      return;
    }
    let url = '';
    let cancelled = false;
    setSubtitleUrl('');
    fetch(driveUrl(selectedSubId, 'text/plain'))
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((text) => {
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([srtToVtt(text)], { type: 'text/vtt' }));
        setSubtitleUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSubtitleUrl('');
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [selectedSubId]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks || v.textTracks.length === 0) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = selectedSubId && subtitleUrl ? 'showing' : 'hidden';
    }
  }, [selectedSubId, subtitleUrl]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const syncAudioTime = useCallback((time: number, force = false) => {
    const a = audioRef.current;
    if (!a || !activeSidecarAudio) return;
    if (a.readyState < 1) return;
    if (force || Math.abs(a.currentTime - time) > 0.15) {
      try {
        a.currentTime = Math.max(0, Number.isFinite(a.duration) ? Math.min(a.duration, time) : time);
      } catch {
        // Ignore seek errors before audio metadata is ready.
      }
    }
  }, [activeSidecarAudio]);

  const pauseForAudioBuffer = useCallback(() => {
    const v = videoRef.current;
    const { state, pauseVideo } = onAudioWaiting(syncStateRef.current, Boolean(v && !v.paused));
    applySyncState(state);
    if (pauseVideo && v) {
      v.pause();
    }
  }, [applySyncState]);

  const handleAudioReady = useCallback((a: HTMLAudioElement) => {
    const v = videoRef.current;
    const { state, resumeBoth, playAudioOnly } = onAudioReady(
      syncStateRef.current,
      Boolean(!v || v.paused),
    );
    applySyncState(state);
    if (v && a.readyState >= 1 && Math.abs(a.currentTime - v.currentTime) > 0.15) {
      try {
        a.currentTime = Math.max(
          0,
          Number.isFinite(a.duration) ? Math.min(a.duration, v.currentTime) : v.currentTime,
        );
      } catch {
        // Ignore seek errors before audio metadata is ready.
      }
    }
    if (resumeBoth && v) {
      setPlaying(true);
      v.play().catch(() => {});
      a.play().catch(() => {});
    } else if (playAudioOnly && a.paused) {
      a.play().catch(() => {});
    }
  }, [applySyncState]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const a = audioRef.current;
    if (syncStateRef.current.audioBuffering) {
      const { state, nextPlaying } = onTogglePlayWhileAudioBuffering(syncStateRef.current);
      applySyncState(state);
      setPlaying(nextPlaying);
      if (!nextPlaying) {
        v.pause();
        a?.pause();
      }
      scheduleHide();
      return;
    }
    if (v.paused) {
      v.play().catch(() => {});
      if (a && activeSidecarAudio) {
        if (a.readyState < 3) {
          pauseForAudioBuffer();
        } else {
          syncAudioTime(v.currentTime, true);
          a.play().catch(() => {});
        }
      }
    } else {
      v.pause();
      a?.pause();
    }
    scheduleHide();
  }, [activeSidecarAudio, applySyncState, pauseForAudioBuffer, scheduleHide, syncAudioTime]);

  const seekBy = useCallback(
    (delta: number, revealControls = true) => {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration)) return;
      const next = Math.max(0, Math.min(v.duration, v.currentTime + delta));
      v.currentTime = next;
      syncAudioTime(next, true);
      setCurrentTime(next);
      if (revealControls) scheduleHide();
    },
    [scheduleHide, syncAudioTime],
  );

  const adjustVolume = useCallback(
    (delta: number) => {
      const { volume: nextVol, muted: nextMuted } = stepVolume(volume, muted, delta);
      const v = videoRef.current;
      const a = audioRef.current;
      setVolume(nextVol);
      setMuted(nextMuted);
      if (v) {
        v.volume = nextVol;
        v.muted = activeSidecarAudio ? true : nextMuted;
      }
      if (a) {
        a.volume = nextVol;
        a.muted = nextMuted;
      }
      setVolHud(nextMuted ? 'Muted' : `${Math.round(nextVol * 100)}%`);
      window.clearTimeout(volHudTimerRef.current);
      volHudTimerRef.current = window.setTimeout(() => setVolHud(null), 900);
      scheduleHide();
    },
    [activeSidecarAudio, muted, scheduleHide, volume],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const nextMuted = !prev;
      if (!nextMuted && volume === 0) {
        setVolume(0.8);
      }
      return nextMuted;
    });
  }, [volume]);

  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current;
    const v = videoRef.current;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else if (stage?.requestFullscreen) {
      stage.requestFullscreen().catch(() => {
        v?.webkitEnterFullscreen?.();
      });
    } else {
      v?.webkitEnterFullscreen?.();
    }
  }, []);

  const handleClose = useCallback(() => {
    save();
    onClose();
  }, [save, onClose]);

  const handleSelectNext = useCallback(
    (nextMovie: Movie) => {
      save();
      onSelectMovie(nextMovie);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [save, onSelectMovie],
  );

  const toggleCc = useCallback(() => {
    if (!availableSubtitles.length) return;
    setSelectedSubId((prev) => {
      if (prev) {
        lastSubIdRef.current = prev;
        return null;
      }
      const fallback = lastSubIdRef.current;
      if (fallback && availableSubtitles.some((s) => s.id === fallback)) return fallback;
      return availableSubtitles[0].id;
    });
  }, [availableSubtitles]);

  const handleSelectAudio = useCallback(
    (choice: AudioChoice) => {
      if (choice.key === selectedAudioKey) {
        setTracksMenuOpen(false);
        return;
      }
      setError('');
      const v = videoRef.current;
      if (choice.kind === 'sidecar') {
        const { state, pauseVideo } = onSelectSidecarAudio(
          syncStateRef.current,
          Boolean(v && !v.paused),
        );
        applySyncState(state);
        if (pauseVideo && v) {
          v.pause();
        }
        setSelectedAudioKey(choice.key);
        setTracksMenuOpen(false);
        return;
      }

      const { state, resumeVideo } = onSelectDefaultAudio(syncStateRef.current);
      applySyncState(state);
      setSelectedAudioKey(choice.key);
      if (v) {
        v.muted = muted;
      }
      if (choice.kind === 'native' && v?.audioTracks) {
        for (let i = 0; i < v.audioTracks.length; i++) {
          v.audioTracks[i].enabled = i === choice.nativeIndex;
        }
        setNativeAudioTracks(readNativeAudioTracks(v));
      }
      if (resumeVideo && v?.paused) {
        v.play().catch(() => {});
      }
      setTracksMenuOpen(false);
    },
    [applySyncState, muted, readNativeAudioTracks, selectedAudioKey],
  );

  const handleSelectSubtitle = useCallback((id: string | null) => {
    if (id) lastSubIdRef.current = id;
    setSelectedSubId(id);
    setTracksMenuOpen(false);
  }, []);

  useEffect(() => {
    if (nextCountdown === null || !nextItem) return;
    if (nextCountdown <= 0) {
      setNextCountdown(null);
      handleSelectNext(nextItem);
      return;
    }
    const timer = window.setTimeout(() => setNextCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, nextItem, handleSelectNext]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.matches('input, textarea, select') || target.isContentEditable)) {
        if (target.tagName !== 'INPUT' || (target as HTMLInputElement).type !== 'range') return;
      }
      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        handleClose();
      } else if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-prefs.skipSeconds);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(prefs.skipSeconds);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        adjustVolume(0.05);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        adjustVolume(-0.05);
      } else if (e.shiftKey && e.key.toLowerCase() === 'n' && nextItem) {
        e.preventDefault();
        handleSelectNext(nextItem);
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 'c') {
        toggleCc();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleClose,
    togglePlay,
    seekBy,
    adjustVolume,
    nextItem,
    handleSelectNext,
    prefs.skipSeconds,
    toggleMute,
    toggleCc,
    toggleFullscreen,
  ]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = () => {
      setSpeedMenuOpen(false);
      setTracksMenuOpen(false);
    };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, [menuOpen]);

  function handleSpeedChange(next: PlaybackSpeed) {
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
    if (audioRef.current) audioRef.current.playbackRate = next;
    setSpeedMenuOpen(false);
  }

  function handleVolumeChange(val: number) {
    const v = videoRef.current;
    const a = audioRef.current;
    setVolume(val);
    setMuted(val === 0);
    if (v) {
      v.volume = val;
      v.muted = activeSidecarAudio ? true : val === 0;
    }
    if (a) {
      a.volume = val;
      a.muted = val === 0;
    }
  }

  const getClickPointerType = (e: MouseEvent<HTMLVideoElement>) =>
    (e.nativeEvent as globalThis.PointerEvent).pointerType || lastPointerTypeRef.current;

  function handleVideoClick(e: MouseEvent<HTMLVideoElement>) {
    const pointerType = getClickPointerType(e);
    if (isTouchPointer(pointerType) && !menuOpen) {
      const rect = e.currentTarget.getBoundingClientRect();
      const zone = getTapSkipZone(e.clientX, rect.left, rect.width);
      if (zone !== 'center') {
        const now = Date.now();
        if (now - lastTouchTapRef.current.time <= 300 && lastTouchTapRef.current.zone === zone) {
          window.clearTimeout(tapTimerRef.current);
          lastTouchTapRef.current = { time: now, zone };
          seekBy(zone === 'left' ? -prefs.skipSeconds : prefs.skipSeconds, false);
          setSkipHud((prev) => ({
            side: zone,
            seconds: prev?.side === zone ? prev.seconds + prefs.skipSeconds : prefs.skipSeconds,
          }));
          window.clearTimeout(skipHudTimerRef.current);
          skipHudTimerRef.current = window.setTimeout(() => setSkipHud(null), 750);
          return;
        }
        lastTouchTapRef.current = { time: now, zone };
        window.clearTimeout(tapTimerRef.current);
        const action = resolveVideoSurfaceTap({
          pointerType,
          controlsVisible,
          playing,
          menuOpen,
        });
        tapTimerRef.current = window.setTimeout(() => {
          if (action === 'show-controls') scheduleHide();
          else if (action === 'hide-controls') hideControlsNow();
        }, 240);
        return;
      }
      window.clearTimeout(tapTimerRef.current);
      lastTouchTapRef.current = { time: 0, zone: 'center' };
    }

    const action = resolveVideoSurfaceTap({
      pointerType,
      controlsVisible,
      playing,
      menuOpen,
    });
    if (action === 'close-menus') {
      setSpeedMenuOpen(false);
      setTracksMenuOpen(false);
      scheduleHide();
    } else if (action === 'toggle-play') {
      togglePlay();
    } else if (action === 'show-controls') {
      scheduleHide();
    } else {
      hideControlsNow();
    }
  }

  function handleVideoDoubleClick(e: MouseEvent<HTMLVideoElement>) {
    if (isTouchPointer(getClickPointerType(e))) return;
    toggleFullscreen();
  }

  function handleMarkWatched() {
    if (saved?.completed) {
      onClearProgress(movie.drive_file_id);
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
        setCurrentTime(0);
      }
    } else {
      save(true);
    }
  }

  const showTracksButton = availableSubtitles.length > 0 || audioChoices.length > 1;
  const singleSubtitleOnly = audioChoices.length <= 1 && availableSubtitles.length === 1;
  const hasNonDefaultAudio =
    Boolean(activeSidecarAudio) ||
    (selectedAudioKey.startsWith('native:') && audioChoices.length > 1 && selectedAudioKey !== audioChoices[0]?.key);
  const tracksButtonActive = Boolean(selectedSubId) || hasNonDefaultAudio || tracksMenuOpen;

  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const metaLine = isEpisode(movie)
    ? [episodeCode, formatDuration(duration)].filter(Boolean).join(' · ')
    : [movie.year, formatDuration(duration)].filter(Boolean).join(' · ');
  const stageClass = [
    'video-stage',
    touchMode ? 'is-touch' : '',
    !controlsVisible && playing && !menuOpen && !isScrubbing ? 'controls-hidden' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const showCenterPlayPause =
    !buffering && !menuOpen && (!playing || (touchMode && controlsVisible));
  const showUpNextOverlay = shouldShowUpNextPrompt(
    currentTime,
    duration,
    Boolean(nextItem),
    upNextDismissed,
    ended,
  );

  return (
    <div className="player-wrap">
      <div
        ref={stageRef}
        className={stageClass}
        onPointerDownCapture={(e) => {
          const pt = e.pointerType || 'mouse';
          lastPointerTypeRef.current = pt;
          setTouchMode(isTouchPointer(pt));
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') scheduleHide();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && playing && !menuOpen && !isScrubbing) {
            setControlsVisible(false);
          }
        }}
      >
        <div className="stage-top" onPointerDown={scheduleHide}>
          <button
            className="p-btn"
            type="button"
            onClick={handleClose}
            aria-label="Back to library"
          >
            <Icon name="back" size={18} />
          </button>
          <span className="stage-title">{stageTitle}</span>
        </div>

        <video
          key={movie.drive_file_id}
          ref={videoRef}
          className={`video-el sub-${prefs.subtitleSize}`}
          src={driveUrl(movie.drive_file_id, movie.mime_type, movie.size)}
          autoPlay
          playsInline
          preload="metadata"
          onClick={handleVideoClick}
          onDoubleClick={handleVideoDoubleClick}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget as WebkitVideoElement;
            v.playbackRate = speed;
            v.volume = volume;
            v.muted = activeSidecarAudio ? true : muted;
            setDuration(Number.isFinite(v.duration) ? v.duration : movie.duration_seconds ?? 0);
            if (prefs.resumeMode === 'auto') {
              const at = resumeAt(saved?.position_seconds, v.duration);
              if (at) v.currentTime = at;
            }
            const native = readNativeAudioTracks(v);
            setNativeAudioTracks(native);
            if (native.length > 1) {
              const enabled = native.find((t) => t.enabled) ?? native[0];
              setSelectedAudioKey(`native:${enabled.index}`);
            }
            setCurrentTime(v.currentTime);
            readyRef.current = true;
            applySyncState({ ...syncStateRef.current, videoBuffering: false });
          }}
          onPlay={() => {
            if (ended) {
              setEnded(false);
              setNextCountdown(null);
            }
            const v = videoRef.current;
            const a = audioRef.current;
            if (v && activeSidecarAudio && syncStateRef.current.audioBuffering) {
              applySyncState({ ...syncStateRef.current, resumeAfterAudio: true });
              v.pause();
              return;
            }
            setPlaying(true);
            if (v && a && activeSidecarAudio) {
              syncAudioTime(v.currentTime);
              a.play().catch(() => {});
            }
          }}
          onPause={() => {
            if (isInternalAudioPause(syncStateRef.current)) return;
            setPlaying(false);
            audioRef.current?.pause();
            save();
          }}
          onWaiting={() => {
            applySyncState({ ...syncStateRef.current, videoBuffering: true });
            audioRef.current?.pause();
          }}
          onPlaying={() => {
            const v = videoRef.current;
            const a = audioRef.current;
            applySyncState({ ...syncStateRef.current, videoBuffering: false });
            if (v && activeSidecarAudio && syncStateRef.current.audioBuffering) {
              applySyncState({ ...syncStateRef.current, resumeAfterAudio: true });
              v.pause();
              return;
            }
            if (v && a && activeSidecarAudio) {
              syncAudioTime(v.currentTime);
              a.play().catch(() => {});
            }
          }}
          onCanPlay={() => applySyncState({ ...syncStateRef.current, videoBuffering: false })}
          onSeeking={(e) => {
            if (ended) {
              setEnded(false);
              setNextCountdown(null);
            }
            const v = e.currentTarget;
            syncAudioTime(v.currentTime, true);
            const a = audioRef.current;
            if (activeSidecarAudio && a && a.readyState < 3 && !v.paused) {
              pauseForAudioBuffer();
            }
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setCurrentTime(v.currentTime);
            const a = audioRef.current;
            if (
              activeSidecarAudio &&
              a &&
              !v.paused &&
              !a.paused &&
              a.readyState >= 2 &&
              Math.abs(a.currentTime - v.currentTime) > 0.35
            ) {
              syncAudioTime(v.currentTime, true);
            }
            if (Date.now() - lastSaveRef.current > 10_000) save();
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onSeeked={(e) => {
            const v = e.currentTarget;
            syncAudioTime(v.currentTime, true);
            const a = audioRef.current;
            if (activeSidecarAudio && a && a.readyState < 3 && !v.paused) {
              pauseForAudioBuffer();
            }
            save();
          }}
          onEnded={() => {
            applySyncState({
              ...syncStateRef.current,
              audioBuffering: false,
              resumeAfterAudio: false,
            });
            audioRef.current?.pause();
            save(true);
            setEnded(true);
            setUpNextDismissed(false);
            if (prefs.autoPlayNext && nextItem) {
              setNextCountdown(5);
            }
          }}
          onError={() => {
            applySyncState({
              videoBuffering: false,
              audioBuffering: false,
              resumeAfterAudio: false,
            });
            setError('Cannot play this file. Check codec compatibility (MP4 H.264 + AAC) or Drive access.');
          }}
        >
          {subtitleUrl && activeSub && (
            <track
              key={subtitleUrl}
              kind="subtitles"
              label={activeSub.label}
              srcLang={activeSub.lang || 'en'}
              src={subtitleUrl}
              default
            />
          )}
        </video>

        {activeSidecarAudio && (
          <audio
            key={activeSidecarAudio.id}
            ref={audioRef}
            src={driveUrl(activeSidecarAudio.id, activeSidecarAudio.mime_type, activeSidecarAudio.size)}
            preload="auto"
            onLoadStart={() => pauseForAudioBuffer()}
            onLoadedMetadata={(e) => {
              const a = e.currentTarget;
              const v = videoRef.current;
              a.volume = volume;
              a.muted = muted;
              a.playbackRate = speed;
              if (v) {
                try {
                  a.currentTime = Math.max(
                    0,
                    Number.isFinite(a.duration) ? Math.min(a.duration, v.currentTime) : v.currentTime,
                  );
                } catch {
                  // Ignore if not yet seekable.
                }
              }
              if (a.readyState >= 3) {
                handleAudioReady(a);
              }
            }}
            onCanPlay={(e) => handleAudioReady(e.currentTarget)}
            onSeeked={(e) => {
              if (syncStateRef.current.audioBuffering && e.currentTarget.readyState >= 3) {
                handleAudioReady(e.currentTarget);
              }
            }}
            onWaiting={() => pauseForAudioBuffer()}
            onPlaying={(e) => handleAudioReady(e.currentTarget)}
            onError={() => {
              const v = videoRef.current;
              const { state, resumeVideo } = onAudioError(
                syncStateRef.current,
                Boolean(v && !v.paused),
              );
              applySyncState(state);
              setSelectedAudioKey('default');
              if (v) {
                v.muted = muted;
                if (resumeVideo && v.paused) {
                  v.play().catch(() => {});
                }
              }
              setError(`Could not load audio track "${activeSidecarAudio.label}". Switched back to default audio.`);
            }}
          />
        )}

        <div className="center-pulse">
          {buffering ? (
            <div className="center-spinner" aria-hidden="true" />
          ) : (
            <button
              type="button"
              className={showCenterPlayPause ? 'center-pulse-btn visible' : 'center-pulse-btn'}
              onClick={togglePlay}
              aria-label={playing ? 'Pause' : 'Play'}
              aria-hidden={!showCenterPlayPause}
              tabIndex={showCenterPlayPause ? 0 : -1}
            >
              <Icon name={playing ? 'pause' : 'play'} size={24} />
            </button>
          )}
        </div>

        {volHud && (
          <div className="stage-hud" aria-live="polite">
            {volHud}
          </div>
        )}

        {skipHud && (
          <div className={`skip-hud ${skipHud.side}`} aria-live="polite">
            {skipHud.side === 'left' ? `-${skipHud.seconds}s` : `+${skipHud.seconds}s`}
          </div>
        )}

        {showUpNextOverlay && nextItem && (
          <div className="upnext-overlay" onPointerDown={(e) => e.stopPropagation()}>
            <div className="upnext-eyebrow">
              {nextCountdown !== null
                ? `Up next in ${nextCountdown}s`
                : isEpisode(nextItem)
                  ? 'Next episode'
                  : 'Up next'}
            </div>
            <div className="upnext-title">{nextItemLabel}</div>
            <div className="upnext-actions">
              <button
                type="button"
                className="btn btn-pri"
                onClick={() => handleSelectNext(nextItem)}
              >
                Play now
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setUpNextDismissed(true);
                  setNextCountdown(null);
                }}
              >
                {nextCountdown !== null ? 'Cancel' : 'Dismiss'}
              </button>
            </div>
          </div>
        )}

        <div className="stage-controls" onPointerDown={scheduleHide}>
          <div className="scrub-meta">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
          <div
            ref={scrubberRef}
            className={isScrubbing ? 'scrubber is-scrubbing' : 'scrubber'}
            onPointerMove={(e) => {
              if (e.pointerType !== 'mouse' || isScrubbing) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setScrubTip(computeScrubPosition(e.clientX, rect.left, rect.width, duration));
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse' && !isScrubbing) setScrubTip(null);
            }}
          >
            <div className="scrub-track">
              <div className="scrub-buf" style={{ width: `${bufferedPct}%` }} />
              <div className="scrub-fill" style={{ width: `${playedPct}%` }} />
            </div>
            <input
              className="scrub-input"
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              aria-label="Seek timeline"
              onPointerDown={(e) => {
                setIsScrubbing(true);
                window.clearTimeout(hideTimerRef.current);
                setControlsVisible(true);
                const rect = scrubberRef.current?.getBoundingClientRect();
                if (rect) {
                  setScrubTip(computeScrubPosition(e.clientX, rect.left, rect.width, duration));
                }
              }}
              onChange={(e) => {
                const next = Number(e.target.value);
                setCurrentTime(next);
                if (videoRef.current) videoRef.current.currentTime = next;
                syncAudioTime(next, true);
                if (isScrubbing && duration > 0) {
                  setScrubTip({
                    pct: Math.max(0, Math.min(100, (next / duration) * 100)),
                    time: next,
                  });
                } else {
                  scheduleHide();
                }
              }}
            />
            {scrubTip && (
              <div
                className="scrub-tip"
                style={{ left: `clamp(26px, ${scrubTip.pct}%, calc(100% - 26px))` }}
              >
                {formatTime(scrubTip.time)}
              </div>
            )}
          </div>

          <div className="ctrl-row">
            <div className="ctrl-grp">
              <button
                className="p-btn"
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
              >
                <Icon name={playing ? 'pause' : 'play'} size={17} />
              </button>
              <button
                className="p-btn"
                type="button"
                onClick={() => seekBy(-prefs.skipSeconds)}
                aria-label={`Back ${prefs.skipSeconds} seconds`}
              >
                <Icon name="rewind" size={16} />
              </button>
              <button
                className="p-btn"
                type="button"
                onClick={() => seekBy(prefs.skipSeconds)}
                aria-label={`Forward ${prefs.skipSeconds} seconds`}
              >
                <Icon name="forward" size={16} />
              </button>
              {nextItem && (
                <button
                  className="p-btn"
                  type="button"
                  onClick={() => handleSelectNext(nextItem)}
                  aria-label={`Play next: ${nextItemLabel}`}
                  title={`Next: ${nextItemLabel} (Shift+N)`}
                >
                  <Icon name="skipNext" size={16} />
                </button>
              )}
              <div className="vol-wrap">
                <button
                  className="p-btn"
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                >
                  <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={16} />
                </button>
                <input
                  className="vol-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  aria-label="Volume"
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                />
              </div>
              <span className="time-display">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>

            <div className="ctrl-grp">
              {showTracksButton &&
                (singleSubtitleOnly ? (
                  <button
                    className={selectedSubId ? 'p-btn on' : 'p-btn'}
                    type="button"
                    aria-pressed={Boolean(selectedSubId)}
                    aria-label="Toggle subtitles"
                    onClick={toggleCc}
                  >
                    <Icon name="cc" size={17} />
                  </button>
                ) : (
                  <div className="tracks-wrap">
                    <button
                      className={tracksButtonActive ? 'p-btn on' : 'p-btn'}
                      type="button"
                      aria-label="Audio and subtitles"
                      aria-expanded={tracksMenuOpen}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSpeedMenuOpen(false);
                        setTracksMenuOpen((o) => !o);
                      }}
                    >
                      <Icon name="cc" size={17} />
                    </button>
                    {tracksMenuOpen && (
                      <div className="tracks-menu" onClick={(e) => e.stopPropagation()}>
                        <div className={audioChoices.length > 1 && availableSubtitles.length > 0 ? 'tracks-grid two-col' : 'tracks-grid'}>
                          {audioChoices.length > 1 && (
                            <div className="tracks-col">
                              <div className="tracks-head">Audio</div>
                              {audioChoices.map((choice) => (
                                <button
                                  key={choice.key}
                                  type="button"
                                  className={selectedAudioKey === choice.key ? 'active' : ''}
                                  onClick={() => handleSelectAudio(choice)}
                                >
                                  <span>{choice.label}</span>
                                  {selectedAudioKey === choice.key && <Icon name="check" size={14} />}
                                </button>
                              ))}
                            </div>
                          )}
                          {availableSubtitles.length > 0 && (
                            <div className="tracks-col">
                              <div className="tracks-head">Subtitles</div>
                              <button
                                type="button"
                                className={selectedSubId === null ? 'active' : ''}
                                onClick={() => handleSelectSubtitle(null)}
                              >
                                <span>Off</span>
                                {selectedSubId === null && <Icon name="check" size={14} />}
                              </button>
                              {availableSubtitles.map((sub) => (
                                <button
                                  key={sub.id}
                                  type="button"
                                  className={selectedSubId === sub.id ? 'active' : ''}
                                  onClick={() => handleSelectSubtitle(sub.id)}
                                >
                                  <span>{sub.label}</span>
                                  {selectedSubId === sub.id && <Icon name="check" size={14} />}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              <div className="speed-wrap">
                <button
                  className="p-btn speed-btn"
                  type="button"
                  aria-label="Playback speed"
                  aria-expanded={speedMenuOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setTracksMenuOpen(false);
                    setSpeedMenuOpen((o) => !o);
                  }}
                >
                  {speed}x
                </button>
                {speedMenuOpen && (
                  <div className="speed-menu" onClick={(e) => e.stopPropagation()}>
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={speed === s ? 'active' : ''}
                        onClick={() => handleSpeedChange(s)}
                      >
                        <span>{s}x</span>
                        {speed === s && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                className="p-btn"
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              >
                <Icon name={isFullscreen ? 'minimize' : 'expand'} size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>

      <section className="player-below">
        {error && (
          <div className="banner-error" role="alert">
            {error}
          </div>
        )}
        {saveError && (
          <div className="banner-error" role="alert">
            {saveError}
          </div>
        )}

        <div className="below-head">
          <div className="below-info">
            {isEpisode(movie) && movie.series_name && (
              <Link
                className="below-parent"
                to={routePath({ name: 'series', series: movie.series_name })}
              >
                {movie.series_name}
              </Link>
            )}
            {!isEpisode(movie) && movie.collection_name && collectionCount >= 2 && (
              <Link
                className="below-parent"
                to={routePath({ name: 'collection', collection: movie.collection_name })}
              >
                {movie.collection_name}
              </Link>
            )}
            <h1>{movie.title}</h1>
            {metaLine && <div className="below-meta">{metaLine}</div>}
            {(movie.overview || movie.series_overview) && (
              <p className="below-desc">{movie.overview || movie.series_overview}</p>
            )}
          </div>
          <div className="below-actions">
            <button
              className={isFavorite ? 'btn btn-pri' : 'btn'}
              type="button"
              aria-pressed={isFavorite}
              onClick={() => onFavorite(movie)}
            >
              {isFavorite ? 'In My List' : 'My List'}
            </button>
            <button className="btn" type="button" onClick={handleMarkWatched}>
              {saved?.completed ? 'Reset' : 'Mark watched'}
            </button>
          </div>
        </div>

        {upNext.length > 0 && (
          <div className="upnext">
            <div className="upnext-label">Up Next</div>
            <div className="upnext-grid">
              {upNext.map((next) => {
                const thumb = posterSrc(next);
                return (
                  <button
                    key={next.drive_file_id}
                    className="un-item"
                    type="button"
                    onClick={() => handleSelectNext(next)}
                  >
                    <div className="un-thumb">
                      {thumb ? (
                        <img alt="" loading="lazy" referrerPolicy="no-referrer" src={thumb} />
                      ) : (
                        <span>{next.title.slice(0, 2).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="un-meta">
                      <strong>{next.title}</strong>
                      <span>
                        {isEpisode(next)
                          ? [next.series_name, formatEpisodeCode(next.season, next.episode)].filter(Boolean).join(' · ')
                          : next.year ?? ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
