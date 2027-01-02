export type SubtitleProvider = 'subdl' | 'opensubtitles';

export interface SubtitleTrack {
  id: string;
  lang: string;
  label: string;
  source?: 'drive' | 'online';
  provider?: SubtitleProvider;
  releaseName?: string | null;
  cacheId?: string;
}

export interface OnlineSubtitleCandidate {
  provider: SubtitleProvider;
  providerSubId: string;
  lang: string;
  label: string;
  releaseName: string;
  hi: boolean;
  format: 'srt' | 'vtt' | 'zip';
  downloadUrl: string | null;
  season: number | null;
  episode: number | null;
  downloadCount: number;
}

export interface CachedSubtitleRow {
  id: string;
  drive_file_id: string;
  lang: string;
  label: string;
  provider: SubtitleProvider;
  provider_sub_id: string;
  release_name: string | null;
  created_at?: string;
}

export interface OnlineSubtitleSearchResult {
  configured: boolean;
  candidates: OnlineSubtitleCandidate[];
}

export interface OnlineSubtitleDownloadResult {
  track: SubtitleTrack | null;
  content: string | null;
  cached?: boolean;
  configured?: boolean;
}

export interface AudioTrackOption {
  id: string;
  lang: string;
  label: string;
  mime_type: string;
  size: number;
}

export interface Movie {
  drive_file_id: string;
  name?: string;
  title: string;
  year: number | null;
  folder: string;
  mime_type: string;
  size: number;
  duration_seconds: number | null;
  poster_file_id: string | null;
  poster_mime_type: string | null;
  poster_url: string | null;
  overview: string | null;
  subtitles?: SubtitleTrack[] | null;
  audio_tracks?: AudioTrackOption[] | null;
  kind?: 'movie' | 'episode' | null;
  collection_name?: string | null;
  series_name?: string | null;
  season?: number | null;
  episode?: number | null;
  episode_title?: string | null;
  // Hydrated client-side from public.series.
  series_poster_url?: string | null;
  series_overview?: string | null;
  added_at: string;
  synced_at: string;
}

export interface SeriesMeta {
  series_key: string;
  name?: string;
  poster_url: string | null;
  overview: string | null;
  synced_at?: string;
}

export interface Progress {
  drive_file_id: string;
  position_seconds: number;
  duration_seconds: number;
  completed: boolean;
  updated_at: string;
}

export interface DriveToken {
  value: string;
  expiresAt: number;
  isAdmin?: boolean;
}

export interface LibraryStats {
  movieCount: number;
  seriesCount: number;
  episodeCount: number;
  extraCount: number;
  totalVideos: number;
}

export interface SubtitleAuditItem {
  movie: Movie;
  kind: 'movie' | 'episode';
  displayTitle: string;
  subtitle: string;
  driveSubtitles: SubtitleTrack[];
  onlineSubtitles: SubtitleTrack[];
  totalSubtitles: number;
  hasSubtitles: boolean;
}

export type ThemeMode = 'system' | 'dark' | 'light';
export type ResumeMode = 'auto' | 'start';
export type SubtitleSize = 'small' | 'medium' | 'large';
export type SkipSeconds = 5 | 10 | 15 | 30;
export type PlaybackSpeed = 0.75 | 1 | 1.25 | 1.5 | 2;
export type SyncIntervalMinutes = 10 | 30 | 0;

export interface Preferences {
  themeMode: ThemeMode;
  sidebarCollapsed: boolean;
  resumeMode: ResumeMode;
  skipSeconds: SkipSeconds;
  defaultSpeed: PlaybackSpeed;
  autoPlayNext: boolean;
  autoSubtitles: boolean;
  subtitleSize: SubtitleSize;
  syncIntervalMinutes: SyncIntervalMinutes;
}
