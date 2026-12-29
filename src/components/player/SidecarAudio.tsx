import type { RefObject } from 'react';
import { driveUrl, type AudioTrackOption } from '../../api.ts';
import type { PlaybackSpeed } from '../../preferences.ts';
import type { WebkitVideoElement } from './types.ts';

interface SidecarAudioProps {
  track: AudioTrackOption;
  audioRef: RefObject<HTMLAudioElement | null>;
  videoRef: RefObject<WebkitVideoElement | null>;
  volume: number;
  muted: boolean;
  speed: PlaybackSpeed;
  isAudioBuffering: () => boolean;
  onPauseForBuffer: () => void;
  onAudioReady: (audio: HTMLAudioElement) => void;
  onAudioError: () => void;
}

export function SidecarAudio({
  track,
  audioRef,
  videoRef,
  volume,
  muted,
  speed,
  isAudioBuffering,
  onPauseForBuffer,
  onAudioReady,
  onAudioError,
}: SidecarAudioProps) {
  return (
    <audio
      key={track.id}
      ref={audioRef}
      src={driveUrl(track.id, track.mime_type, track.size)}
      preload="auto"
      onLoadStart={onPauseForBuffer}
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
          onAudioReady(a);
        }
      }}
      onCanPlay={(e) => onAudioReady(e.currentTarget)}
      onSeeked={(e) => {
        if (isAudioBuffering() && e.currentTarget.readyState >= 3) {
          onAudioReady(e.currentTarget);
        }
      }}
      onWaiting={onPauseForBuffer}
      onPlaying={(e) => onAudioReady(e.currentTarget)}
      onError={onAudioError}
    />
  );
}
