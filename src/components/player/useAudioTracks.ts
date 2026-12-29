import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Movie } from '../../api.ts';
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
} from '../../playback.ts';
import type { PlaybackSpeed } from '../../preferences.ts';
import type { AudioChoice, NativeAudioOption, WebkitVideoElement } from './types.ts';

interface UseAudioTracksOptions {
  movie: Movie;
  videoRef: RefObject<WebkitVideoElement | null>;
  audioRef: RefObject<HTMLAudioElement | null>;
  volume: number;
  muted: boolean;
  speed: PlaybackSpeed;
  onPlayingChange: (playing: boolean) => void;
  onError: (msg: string) => void;
}

export function useAudioTracks({
  movie,
  videoRef,
  audioRef,
  volume,
  muted,
  speed,
  onPlayingChange,
  onError,
}: UseAudioTracksOptions) {
  const syncStateRef = useRef<AudioSyncState>(initialAudioSyncState());
  const sidecarAudioTracks = useMemo(() => movie.audio_tracks ?? [], [movie.audio_tracks]);

  const [nativeAudioTracks, setNativeAudioTracks] = useState<NativeAudioOption[]>([]);
  const [selectedAudioKey, setSelectedAudioKey] = useState<string>('default');
  const [buffering, setBuffering] = useState(true);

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

  const hasNonDefaultAudio =
    Boolean(activeSidecarAudio) ||
    (selectedAudioKey.startsWith('native:') &&
      audioChoices.length > 1 &&
      selectedAudioKey !== audioChoices[0]?.key);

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
    setNativeAudioTracks([]);
    setSelectedAudioKey('default');
    applySyncState(initialAudioSyncState());
  }, [movie.drive_file_id, applySyncState]);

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
  }, [movie.drive_file_id, nativeAudioTracks.length, readNativeAudioTracks, videoRef]);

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
  }, [activeSidecarAudio, muted, volume, speed, videoRef, audioRef]);

  const syncNativeTracksFromVideo = useCallback(
    (video: WebkitVideoElement) => {
      const native = readNativeAudioTracks(video);
      setNativeAudioTracks(native);
      if (native.length > 1) {
        const enabled = native.find((t) => t.enabled) ?? native[0];
        setSelectedAudioKey(`native:${enabled.index}`);
      }
    },
    [readNativeAudioTracks],
  );

  const syncAudioTime = useCallback(
    (time: number, force = false) => {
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
    },
    [activeSidecarAudio, audioRef],
  );

  const pauseForAudioBuffer = useCallback(() => {
    const v = videoRef.current;
    const { state, pauseVideo } = onAudioWaiting(syncStateRef.current, Boolean(v && !v.paused));
    applySyncState(state);
    if (pauseVideo && v) {
      v.pause();
    }
  }, [applySyncState, videoRef]);

  const handleAudioReady = useCallback(
    (a: HTMLAudioElement) => {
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
        onPlayingChange(true);
        v.play().catch(() => {});
        a.play().catch(() => {});
      } else if (playAudioOnly && a.paused) {
        a.play().catch(() => {});
      }
    },
    [applySyncState, onPlayingChange, videoRef],
  );

  const selectAudio = useCallback(
    (choice: AudioChoice) => {
      if (choice.key === selectedAudioKey) return;
      onError('');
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
    },
    [applySyncState, muted, onError, readNativeAudioTracks, selectedAudioKey, videoRef],
  );

  const handleAudioError = useCallback(() => {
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
    if (activeSidecarAudio) {
      onError(`Could not load audio track "${activeSidecarAudio.label}". Switched back to default audio.`);
    }
  }, [activeSidecarAudio, applySyncState, muted, onError, videoRef]);

  const togglePlayWhileAudioBuffering = useCallback(() => {
    const { state, nextPlaying } = onTogglePlayWhileAudioBuffering(syncStateRef.current);
    applySyncState(state);
    onPlayingChange(nextPlaying);
    if (!nextPlaying) {
      videoRef.current?.pause();
      audioRef.current?.pause();
    }
  }, [applySyncState, audioRef, onPlayingChange, videoRef]);

  return {
    audioChoices,
    selectedAudioKey,
    activeSidecarAudio,
    hasNonDefaultAudio,
    buffering,
    syncStateRef,
    applySyncState,
    syncNativeTracksFromVideo,
    syncAudioTime,
    pauseForAudioBuffer,
    handleAudioReady,
    selectAudio,
    handleAudioError,
    togglePlayWhileAudioBuffering,
  };
}
