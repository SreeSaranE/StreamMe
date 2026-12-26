export type ThemeMode = 'system' | 'dark' | 'light';
type ResumeMode = 'auto' | 'start';
type SubtitleSize = 'small' | 'medium' | 'large';
export type SkipSeconds = 5 | 10 | 15 | 30;
export type PlaybackSpeed = 0.75 | 1 | 1.25 | 1.5 | 2;
type SyncIntervalMinutes = 10 | 30 | 0;

export interface Preferences {
  themeMode: ThemeMode;
  sidebarCollapsed: boolean;
  reduceMotion: boolean;
  resumeMode: ResumeMode;
  skipSeconds: SkipSeconds;
  defaultSpeed: PlaybackSpeed;
  autoPlayNext: boolean;
  autoSubtitles: boolean;
  subtitleSize: SubtitleSize;
  syncIntervalMinutes: SyncIntervalMinutes;
}

export const DEFAULT_PREFERENCES: Preferences = {
  themeMode: 'light',
  sidebarCollapsed: false,
  reduceMotion: false,
  resumeMode: 'auto',
  skipSeconds: 10,
  defaultSpeed: 1,
  autoPlayNext: true,
  autoSubtitles: true,
  subtitleSize: 'medium',
  syncIntervalMinutes: 10,
};

const STORAGE_KEY = 'my-media-prefs-v1';

const THEME_MODES: readonly ThemeMode[] = ['system', 'dark', 'light'];
const RESUME_MODES: readonly ResumeMode[] = ['auto', 'start'];
const SUBTITLE_SIZES: readonly SubtitleSize[] = ['small', 'medium', 'large'];
const SKIP_SECONDS: readonly SkipSeconds[] = [5, 10, 15, 30];
const PLAYBACK_SPEEDS: readonly PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];
const SYNC_INTERVALS: readonly SyncIntervalMinutes[] = [10, 30, 0];

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): 'dark' | 'light' {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

export function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return {
      themeMode: pick(parsed.themeMode, THEME_MODES, DEFAULT_PREFERENCES.themeMode),
      sidebarCollapsed: typeof parsed.sidebarCollapsed === 'boolean' ? parsed.sidebarCollapsed : DEFAULT_PREFERENCES.sidebarCollapsed,
      reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : DEFAULT_PREFERENCES.reduceMotion,
      resumeMode: pick(parsed.resumeMode, RESUME_MODES, DEFAULT_PREFERENCES.resumeMode),
      skipSeconds: pick(parsed.skipSeconds, SKIP_SECONDS, DEFAULT_PREFERENCES.skipSeconds),
      defaultSpeed: pick(parsed.defaultSpeed, PLAYBACK_SPEEDS, DEFAULT_PREFERENCES.defaultSpeed),
      autoPlayNext: typeof parsed.autoPlayNext === 'boolean' ? parsed.autoPlayNext : DEFAULT_PREFERENCES.autoPlayNext,
      autoSubtitles: typeof parsed.autoSubtitles === 'boolean' ? parsed.autoSubtitles : DEFAULT_PREFERENCES.autoSubtitles,
      subtitleSize: pick(parsed.subtitleSize, SUBTITLE_SIZES, DEFAULT_PREFERENCES.subtitleSize),
      syncIntervalMinutes: pick(parsed.syncIntervalMinutes, SYNC_INTERVALS, DEFAULT_PREFERENCES.syncIntervalMinutes),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: Preferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function applyPreferencesToDom(prefs: Preferences): 'dark' | 'light' {
  const prefersDark =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true;
  const resolved = resolveTheme(prefs.themeMode, prefersDark);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.collapsed = String(prefs.sidebarCollapsed);
  root.dataset.motion = prefs.reduceMotion ? 'reduced' : 'normal';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0a0a0a' : '#f7f7f7');
  return resolved;
}
