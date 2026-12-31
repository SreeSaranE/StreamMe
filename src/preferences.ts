import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  PREFERENCES_STORAGE_KEY,
  resolveTheme,
  type PlaybackSpeed,
  type Preferences,
  type ResumeMode,
  type SkipSeconds,
  type SubtitleSize,
  type SyncIntervalMinutes,
  type ThemeMode,
} from '../shared/preferences';

export {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  PREFERENCES_STORAGE_KEY,
  resolveTheme,
  type PlaybackSpeed,
  type Preferences,
  type ResumeMode,
  type SkipSeconds,
  type SubtitleSize,
  type SyncIntervalMinutes,
  type ThemeMode,
};

export function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return normalizePreferences(parsed);
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: Preferences): void {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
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
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0a0a0a' : '#f7f7f7');
  return resolved;
}
