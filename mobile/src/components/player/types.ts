import type { AudioTrack as ExpoAudioTrack } from 'expo-video';
import type { AudioTrackOption, Movie, Preferences, Progress } from '@shared/types';

export interface AudioChoice {
  key: string;
  label: string;
  kind: 'default' | 'native' | 'sidecar';
  nativeTrack?: ExpoAudioTrack;
  sidecarTrack?: AudioTrackOption;
}

export interface NativePlayerProps {
  movie: Movie;
  movies: Movie[];
  saved?: Progress;
  isFavorite: boolean;
  prefs: Preferences;
  onSelectMovie: (movie: Movie) => void;
  onClose: () => void;
}
