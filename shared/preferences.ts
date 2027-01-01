import type {
  PlaybackSpeed,
  Preferences,
  ResumeMode,
  SkipSeconds,
  SubtitleSize,
  SyncIntervalMinutes,
  ThemeMode,
} from './types';

export type {
  PlaybackSpeed,
  Preferences,
  ResumeMode,
  SkipSeconds,
  SubtitleSize,
  SyncIntervalMinutes,
  ThemeMode,
};

export const DEFAULT_PREFERENCES: Preferences = {
  themeMode: 'system',
  sidebarCollapsed: false,
  resumeMode: 'auto',
  skipSeconds: 10,
  defaultSpeed: 1,
  autoPlayNext: true,
  autoSubtitles: true,
  subtitleSize: 'medium',
  syncIntervalMinutes: 10,
};

export const PREFERENCES_STORAGE_KEY = 'my-media-prefs-v1';

export const THEME_MODES: readonly ThemeMode[] = ['system', 'dark', 'light'];
export const RESUME_MODES: readonly ResumeMode[] = ['auto', 'start'];
export const SUBTITLE_SIZES: readonly SubtitleSize[] = ['small', 'medium', 'large'];
export const SKIP_SECONDS: readonly SkipSeconds[] = [5, 10, 15, 30];
export const PLAYBACK_SPEEDS: readonly PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];
export const SYNC_INTERVALS: readonly SyncIntervalMinutes[] = [10, 30, 0];

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): 'dark' | 'light' {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

export function normalizePreferences(
  parsed: Partial<Preferences> | null | undefined,
): Preferences {
  if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PREFERENCES };
  return {
    themeMode: pick(parsed.themeMode, THEME_MODES, DEFAULT_PREFERENCES.themeMode),
    sidebarCollapsed:
      typeof parsed.sidebarCollapsed === 'boolean'
        ? parsed.sidebarCollapsed
        : DEFAULT_PREFERENCES.sidebarCollapsed,
    resumeMode: pick(parsed.resumeMode, RESUME_MODES, DEFAULT_PREFERENCES.resumeMode),
    skipSeconds: pick(parsed.skipSeconds, SKIP_SECONDS, DEFAULT_PREFERENCES.skipSeconds),
    defaultSpeed: pick(parsed.defaultSpeed, PLAYBACK_SPEEDS, DEFAULT_PREFERENCES.defaultSpeed),
    autoPlayNext:
      typeof parsed.autoPlayNext === 'boolean'
        ? parsed.autoPlayNext
        : DEFAULT_PREFERENCES.autoPlayNext,
    autoSubtitles:
      typeof parsed.autoSubtitles === 'boolean'
        ? parsed.autoSubtitles
        : DEFAULT_PREFERENCES.autoSubtitles,
    subtitleSize: pick(parsed.subtitleSize, SUBTITLE_SIZES, DEFAULT_PREFERENCES.subtitleSize),
    syncIntervalMinutes: pick(
      parsed.syncIntervalMinutes,
      SYNC_INTERVALS,
      DEFAULT_PREFERENCES.syncIntervalMinutes,
    ),
  };
}
