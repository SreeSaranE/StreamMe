import type { AudioTrackOption, Movie, Progress } from '../../api.ts';
import type { PlaybackSpeed, Preferences } from '../../preferences.ts';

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

export interface WebkitVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  readonly audioTracks?: NativeAudioTrackList;
}

export interface NativeAudioOption {
  index: number;
  label: string;
  enabled: boolean;
}

export type AudioChoice =
  | { key: 'default'; label: string; kind: 'default' }
  | { key: string; label: string; kind: 'native'; nativeIndex: number }
  | { key: string; label: string; kind: 'sidecar'; track: AudioTrackOption };

export interface PlayerProps {
  movie: Movie;
  movies: Movie[];
  progress: Record<string, Progress>;
  saved?: Progress;
  isFavorite: boolean;
  prefs: Preferences;
  onUpdatePrefs: (patch: Partial<Preferences>) => void;
  onNotify: (message: string) => void;
  onProgress: (p: Progress) => void;
  onClearProgress: (driveFileId: string) => void;
  onFavorite: (m: Movie) => void;
  onSelectMovie: (m: Movie) => void;
  onClose: () => void;
}

export const SPEEDS: PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];
