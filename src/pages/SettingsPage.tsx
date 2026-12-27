import type { Movie } from '../api.ts';
import type {
  PlaybackSpeed,
  Preferences,
  SkipSeconds,
  SubtitleSize,
  SyncIntervalMinutes,
  ThemeMode,
} from '../preferences.ts';

interface SettingsPageProps {
  prefs: Preferences;
  movies: Movie[];
  syncing: boolean;
  error: string;
  userEmail: string;
  onUpdatePrefs: (patch: Partial<Preferences>) => void;
  onSync: () => void;
  onRefreshMetadata: () => void;
  onSignOut: () => void;
}

const THEME_MODES: ThemeMode[] = ['light', 'dark', 'system'];
const SUBTITLE_SIZES: SubtitleSize[] = ['small', 'medium', 'large'];
const SYNC_INTERVALS: Array<{ value: SyncIntervalMinutes; label: string }> = [
  { value: 10, label: '10m' },
  { value: 30, label: '30m' },
  { value: 0, label: 'Off' },
];
const SKIPS: SkipSeconds[] = [5, 10, 15, 30];
const SPEEDS: PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];

function formatLastSynced(movies: Movie[]): string {
  const newest = Math.max(0, ...movies.map((m) => Date.parse(m.synced_at) || 0));
  if (!newest) return 'never';
  const diffMin = Math.floor((Date.now() - newest) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(newest).toLocaleDateString();
}

export default function SettingsPage({
  prefs,
  movies,
  syncing,
  error,
  userEmail,
  onUpdatePrefs,
  onSync,
  onRefreshMetadata,
  onSignOut,
}: SettingsPageProps) {
  const countLabel = `${movies.length} video${movies.length === 1 ? '' : 's'}`;
  const resumeOn = prefs.resumeMode === 'auto';

  return (
    <div className="settings-page">
      <h1 className="page-title">Settings</h1>
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}

      <section className="sec">
        <h2 className="sec-title">Appearance</h2>
        <div className="sec-box">
          <div className="s-row">
            <div className="s-label">Theme</div>
            <div className="seg-inline" role="group" aria-label="Theme">
              {THEME_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={prefs.themeMode === mode ? 'active' : ''}
                  aria-pressed={prefs.themeMode === mode}
                  onClick={() => onUpdatePrefs({ themeMode: mode })}
                >
                  {mode[0].toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="sec">
        <h2 className="sec-title">Playback</h2>
        <div className="sec-box">
          <div className="s-row">
            <div className="s-label">Resume where I left off</div>
            <button
              className="switch"
              type="button"
              role="switch"
              aria-checked={resumeOn}
              aria-label="Resume where I left off"
              onClick={() => onUpdatePrefs({ resumeMode: resumeOn ? 'start' : 'auto' })}
            />
          </div>
          <div className="s-row">
            <div className="s-label">Auto-play next</div>
            <button
              className="switch"
              type="button"
              role="switch"
              aria-checked={prefs.autoPlayNext}
              aria-label="Auto-play next"
              onClick={() => onUpdatePrefs({ autoPlayNext: !prefs.autoPlayNext })}
            />
          </div>
          <div className="s-row">
            <div className="s-label">Auto-enable subtitles</div>
            <button
              className="switch"
              type="button"
              role="switch"
              aria-checked={prefs.autoSubtitles}
              aria-label="Auto-enable subtitles"
              onClick={() => onUpdatePrefs({ autoSubtitles: !prefs.autoSubtitles })}
            />
          </div>
          <div className="s-row">
            <div className="s-label">Subtitle size</div>
            <div className="seg-inline" role="group" aria-label="Subtitle size">
              {SUBTITLE_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  className={prefs.subtitleSize === size ? 'active' : ''}
                  aria-pressed={prefs.subtitleSize === size}
                  onClick={() => onUpdatePrefs({ subtitleSize: size })}
                >
                  {size[0].toUpperCase() + size.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="s-row">
            <div className="s-label">Skip interval</div>
            <div className="seg-inline" role="group" aria-label="Skip interval">
              {SKIPS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={prefs.skipSeconds === s ? 'active' : ''}
                  aria-pressed={prefs.skipSeconds === s}
                  onClick={() => onUpdatePrefs({ skipSeconds: s })}
                >
                  {s}s
                </button>
              ))}
            </div>
          </div>
          <div className="s-row">
            <div className="s-label">Default speed</div>
            <select
              className="s-select"
              aria-label="Default speed"
              value={prefs.defaultSpeed}
              onChange={(e) =>
                onUpdatePrefs({ defaultSpeed: Number(e.target.value) as PlaybackSpeed })
              }
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="sec">
        <h2 className="sec-title">Library</h2>
        <div className="sec-box">
          <div className="s-row">
            <div>
              <div className="s-label">Google Drive sync</div>
              <div className="s-hint">
                {countLabel} · Last synced {formatLastSynced(movies)}
              </div>
            </div>
            <button className="btn btn-pri" type="button" onClick={onSync} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Sync now'}
            </button>
          </div>
          <div className="s-row">
            <div>
              <div className="s-label">TMDB metadata</div>
              <div className="s-hint">
                Re-fetch posters and descriptions for movies and series (up to 60 per sync).
              </div>
            </div>
            <button className="btn" type="button" onClick={onRefreshMetadata} disabled={syncing}>
              {syncing ? 'Refreshing…' : 'Refresh metadata'}
            </button>
          </div>
          <div className="s-row">
            <div className="s-label">Auto-sync on open</div>
            <div className="seg-inline" role="group" aria-label="Auto-sync on open">
              {SYNC_INTERVALS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={prefs.syncIntervalMinutes === opt.value ? 'active' : ''}
                  aria-pressed={prefs.syncIntervalMinutes === opt.value}
                  onClick={() => onUpdatePrefs({ syncIntervalMinutes: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="sec">
        <h2 className="sec-title">Account</h2>
        <div className="sec-box">
          <div className="s-row">
            <div className="s-label">{userEmail}</div>
            <button className="btn" type="button" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
