import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, type AudioSource } from 'expo-audio';
import type { AudioTrack as ExpoAudioTrack, VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { driveMediaUrl } from '@shared/api-core';
import {
  formatNativeAudioLabel,
  initialAudioSyncState,
  isPlayerBuffering,
  onAudioError,
  onAudioReady,
  onAudioWaiting,
  onSelectDefaultAudio,
  onSelectSidecarAudio,
  onTogglePlayWhileAudioBuffering,
  type AudioSyncState,
} from '@shared/playback';
import type { Movie, PlaybackSpeed } from '@shared/types';
import { useLibrary } from '@/context/LibraryContext';
import type { DownloadedAudioFile } from '@/lib/downloads';
import type { AudioChoice } from './types';

interface UseSidecarAudioOptions {
  movie: Movie;
  videoPlayer: VideoPlayer;
  muted: boolean;
  speed: PlaybackSpeed;
  localAudioTracks?: Record<string, DownloadedAudioFile>;
  isOffline?: boolean;
  onPlayingChange: (playing: boolean) => void;
  onError: (msg: string) => void;
}

function getNativeTrackKey(track: ExpoAudioTrack, index: number): string {
  return `native:${track.id || track.language || index}`;
}

export function useSidecarAudio({
  movie,
  videoPlayer,
  muted,
  speed,
  localAudioTracks,
  isOffline = false,
  onPlayingChange,
  onError,
}: UseSidecarAudioOptions) {
  const { driveToken } = useLibrary();
  const syncStateRef = useRef<AudioSyncState>(initialAudioSyncState());
  const seekSeqRef = useRef(0);
  const seekInFlightRef = useRef(false);
  const sidecarAudioTracks = useMemo(() => {
    const tracks = movie.audio_tracks ?? [];
    if (isOffline) {
      return tracks.filter((t) => Boolean(localAudioTracks?.[t.id]?.localUri));
    }
    return tracks;
  }, [movie.audio_tracks, localAudioTracks, isOffline]);

  const [nativeAudioTracks, setNativeAudioTracks] = useState<ExpoAudioTrack[]>([]);
  const [selectedAudioKey, setSelectedAudioKey] = useState<string>('default');
  const [buffering, setBuffering] = useState(true);

  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
      shouldPlayInBackground: false,
      shouldRouteThroughEarpiece: false,
    }).catch(() => {});
  }, []);

  const audioChoices = useMemo<AudioChoice[]>(() => {
    const choices: AudioChoice[] = [];
    if (nativeAudioTracks.length > 1) {
      nativeAudioTracks.forEach((track, index) => {
        choices.push({
          key: getNativeTrackKey(track, index),
          label: formatNativeAudioLabel(track.label || track.name, track.language, index),
          kind: 'native',
          nativeTrack: track,
        });
      });
    } else if (sidecarAudioTracks.length > 0) {
      choices.push({ key: 'default', label: 'Default', kind: 'default' });
    }
    for (const track of sidecarAudioTracks) {
      choices.push({
        key: `sidecar:${track.id}`,
        label: track.label,
        kind: 'sidecar',
        sidecarTrack: track,
      });
    }
    return choices;
  }, [nativeAudioTracks, sidecarAudioTracks]);

  const activeSidecarAudio = useMemo(() => {
    if (!selectedAudioKey.startsWith('sidecar:')) return null;
    const id = selectedAudioKey.slice('sidecar:'.length);
    return sidecarAudioTracks.find((t) => t.id === id) ?? null;
  }, [selectedAudioKey, sidecarAudioTracks]);

  const sidecarSource = useMemo<AudioSource>(() => {
    if (!activeSidecarAudio) return null;
    const localUri = localAudioTracks?.[activeSidecarAudio.id]?.localUri;
    if (localUri) {
      return {
        uri: localUri,
        name: activeSidecarAudio.label,
      };
    }
    if (!driveToken?.value) return null;
    return {
      uri: driveMediaUrl(activeSidecarAudio.id),
      headers: { Authorization: `Bearer ${driveToken.value}` },
      name: activeSidecarAudio.label,
    };
  }, [activeSidecarAudio, localAudioTracks, driveToken?.value]);

  const audioPlayer = useAudioPlayer(sidecarSource, { updateInterval: 250 });
  const audioStatus = useAudioPlayerStatus(audioPlayer);
  const sidecarLoaded = Boolean(
    activeSidecarAudio && audioStatus.isLoaded && !audioStatus.isBuffering,
  );

  useEffect(() => {
    return () => {
      seekSeqRef.current += 1;
      seekInFlightRef.current = false;
    };
  }, [audioPlayer, activeSidecarAudio]);

  const applySyncState = useCallback((next: AudioSyncState) => {
    syncStateRef.current = next;
    setBuffering(isPlayerBuffering(next));
  }, []);

  useEffect(() => {
    setNativeAudioTracks([]);
    setSelectedAudioKey('default');
    applySyncState(initialAudioSyncState());
  }, [movie.drive_file_id, applySyncState]);

  // Keep video muted and mixable while sidecar audio outputs sound.
  useEffect(() => {
    try {
      videoPlayer.muted = Boolean(activeSidecarAudio) || muted;
      videoPlayer.audioMixingMode = activeSidecarAudio ? 'mixWithOthers' : 'doNotMix';
      videoPlayer.playbackRate = speed;
    } catch {
      // Ignore if player is already released.
    }
  }, [videoPlayer, activeSidecarAudio, muted, speed]);

  // Sync sidecar audio player properties.
  useEffect(() => {
    if (!activeSidecarAudio) return;
    try {
      audioPlayer.muted = muted;
      audioPlayer.shouldCorrectPitch = true;
      audioPlayer.playbackRate = speed;
    } catch {
      // Ignore if audio player is not ready.
    }
  }, [audioPlayer, activeSidecarAudio, muted, speed]);

  const syncAudioTime = useCallback(
    (time: number, force = false) => {
      if (!activeSidecarAudio) return;
      if (force || Math.abs(audioPlayer.currentTime - time) > 0.35) {
        audioPlayer.seekTo(Math.max(0, time)).catch(() => {});
      }
    },
    [activeSidecarAudio, audioPlayer],
  );

  // React to sidecar audio loading/buffering/error events.
  useEffect(() => {
    if (!activeSidecarAudio) return;

    if (audioStatus.error) {
      seekSeqRef.current += 1;
      seekInFlightRef.current = false;
      const { state, resumeVideo } = onAudioError(syncStateRef.current, videoPlayer.playing);
      applySyncState(state);
      const label = activeSidecarAudio.label;
      setSelectedAudioKey('default');
      try {
        videoPlayer.muted = muted;
        videoPlayer.audioMixingMode = 'doNotMix';
        if (resumeVideo && !videoPlayer.playing) videoPlayer.play();
      } catch {
        // Ignore if released.
      }
      onError(`Could not load audio track "${label}". Switched back to default audio.`);
      return;
    }

    if (!audioStatus.isLoaded || audioStatus.isBuffering) {
      const { state, pauseVideo } = onAudioWaiting(syncStateRef.current, videoPlayer.playing);
      applySyncState(state);
      if (pauseVideo) {
        try {
          videoPlayer.pause();
        } catch {
          // Ignore if released.
        }
      }
      return;
    }

    const drift = Math.abs(audioStatus.currentTime - videoPlayer.currentTime);
    const needsStart =
      syncStateRef.current.resumeAfterAudio || (videoPlayer.playing && !audioStatus.playing);

    if (drift > 0.35 && needsStart) {
      if (seekInFlightRef.current) return;
      if (audioStatus.playing) {
        try {
          audioPlayer.pause();
        } catch {
          // Ignore if released.
        }
      }
      seekInFlightRef.current = true;
      const seq = ++seekSeqRef.current;
      void (async () => {
        try {
          await audioPlayer.seekTo(Math.max(0, videoPlayer.currentTime));
        } catch {
          // Ignore seek errors on released/reset player.
        } finally {
          if (seekSeqRef.current === seq) {
            seekInFlightRef.current = false;
          }
        }
        if (seekSeqRef.current !== seq) return;
        const { state, resumeBoth, playAudioOnly } = onAudioReady(
          syncStateRef.current,
          !videoPlayer.playing,
        );
        applySyncState(state);
        if (resumeBoth) {
          onPlayingChange(true);
          try {
            videoPlayer.play();
            audioPlayer.play();
          } catch {
            // Ignore if released.
          }
        } else if (playAudioOnly) {
          try {
            audioPlayer.play();
          } catch {
            // Ignore if released.
          }
        }
      })();
      return;
    }

    const { state, resumeBoth, playAudioOnly } = onAudioReady(
      syncStateRef.current,
      !videoPlayer.playing,
    );
    applySyncState(state);

    if (drift > 0.35 && !seekInFlightRef.current) {
      seekInFlightRef.current = true;
      const seq = ++seekSeqRef.current;
      audioPlayer
        .seekTo(Math.max(0, videoPlayer.currentTime))
        .catch(() => {})
        .finally(() => {
          if (seekSeqRef.current === seq) {
            seekInFlightRef.current = false;
          }
        });
    }

    if (resumeBoth) {
      onPlayingChange(true);
      try {
        videoPlayer.play();
        audioPlayer.play();
      } catch {
        // Ignore if released.
      }
    } else if (playAudioOnly && !audioStatus.playing) {
      try {
        audioPlayer.play();
      } catch {
        // Ignore if released.
      }
    }
  }, [
    activeSidecarAudio,
    audioStatus.error,
    audioStatus.isLoaded,
    audioStatus.isBuffering,
    audioStatus.playing,
    audioStatus.currentTime,
    videoPlayer,
    audioPlayer,
    muted,
    applySyncState,
    onPlayingChange,
    onError,
  ]);

  const syncNativeTracks = useCallback(
    (tracks: ExpoAudioTrack[], activeTrack?: ExpoAudioTrack | null) => {
      setNativeAudioTracks(tracks);
      if (tracks.length > 1) {
        const current = activeTrack ?? videoPlayer.audioTrack ?? tracks[0];
        const idx = tracks.findIndex((t) => t.id === current?.id && t.language === current?.language);
        const selectedIdx = idx >= 0 ? idx : 0;
        setSelectedAudioKey((prev) =>
          prev.startsWith('sidecar:') ? prev : getNativeTrackKey(tracks[selectedIdx], selectedIdx),
        );
      }
    },
    [videoPlayer],
  );

  const pauseSidecarAudio = useCallback(() => {
    try {
      audioPlayer.pause();
    } catch {
      // Ignore if released.
    }
  }, [audioPlayer]);

  const playSidecarAudio = useCallback(() => {
    if (!activeSidecarAudio) return;
    if (!audioStatus.isLoaded || audioStatus.isBuffering) {
      const { state, pauseVideo } = onAudioWaiting(syncStateRef.current, true);
      applySyncState(state);
      if (pauseVideo) {
        try {
          videoPlayer.pause();
        } catch {
          // Ignore if released.
        }
      }
      return;
    }
    if (Math.abs(audioPlayer.currentTime - videoPlayer.currentTime) > 0.35) {
      if (seekInFlightRef.current) return;
      seekInFlightRef.current = true;
      const seq = ++seekSeqRef.current;
      void (async () => {
        try {
          await audioPlayer.seekTo(Math.max(0, videoPlayer.currentTime));
        } catch {
          // Ignore seek errors on released/reset player.
        } finally {
          if (seekSeqRef.current === seq) {
            seekInFlightRef.current = false;
          }
        }
        if (seekSeqRef.current !== seq || !videoPlayer.playing) return;
        try {
          audioPlayer.play();
        } catch {
          // Ignore if released.
        }
      })();
      return;
    }
    try {
      audioPlayer.play();
    } catch {
      // Ignore if released.
    }
  }, [activeSidecarAudio, audioPlayer, audioStatus.isLoaded, audioStatus.isBuffering, applySyncState, videoPlayer]);

  const selectAudio = useCallback(
    (choice: AudioChoice) => {
      if (choice.key === selectedAudioKey) return;
      seekSeqRef.current += 1;
      seekInFlightRef.current = false;
      onError('');

      if (choice.kind === 'sidecar') {
        const { state, pauseVideo } = onSelectSidecarAudio(
          syncStateRef.current,
          videoPlayer.playing,
        );
        applySyncState(state);
        if (pauseVideo) {
          try {
            videoPlayer.pause();
          } catch {
            // Ignore if released.
          }
        }
        setSelectedAudioKey(choice.key);
        return;
      }

      const { state, resumeVideo } = onSelectDefaultAudio(syncStateRef.current);
      applySyncState(state);
      pauseSidecarAudio();
      setSelectedAudioKey(choice.key);
      try {
        videoPlayer.muted = muted;
        videoPlayer.audioMixingMode = 'doNotMix';
        if (choice.kind === 'native' && choice.nativeTrack) {
          videoPlayer.audioTrack = choice.nativeTrack;
        }
        if (resumeVideo && !videoPlayer.playing) {
          videoPlayer.play();
        }
      } catch {
        // Ignore if released.
      }
    },
    [selectedAudioKey, onError, videoPlayer, applySyncState, pauseSidecarAudio, muted],
  );

  const togglePlayWhileAudioBuffering = useCallback(() => {
    const { state, nextPlaying } = onTogglePlayWhileAudioBuffering(syncStateRef.current);
    applySyncState(state);
    onPlayingChange(nextPlaying);
    if (!nextPlaying) {
      try {
        videoPlayer.pause();
        audioPlayer.pause();
      } catch {
        // Ignore if released.
      }
    }
  }, [applySyncState, onPlayingChange, videoPlayer, audioPlayer]);

  return {
    audioChoices,
    selectedAudioKey,
    activeSidecarAudio,
    sidecarLoaded,
    buffering,
    syncStateRef,
    applySyncState,
    syncNativeTracks,
    syncAudioTime,
    playSidecarAudio,
    pauseSidecarAudio,
    selectAudio,
    togglePlayWhileAudioBuffering,
  };
}
