import { ErrorBanner } from '../components/ErrorBanner.tsx';
import type {
  PlaybackSpeed,
  Preferences,
  SkipSeconds,
  SubtitleSize,
  ThemeMode,
} from '../preferences.ts';

interface SettingsPageProps {
  prefs: Preferences;
  error: string;
  onDismissError: () => void;
  userEmail: string;
  onUpdatePrefs: (patch: Partial<Preferences>) => void;
  onSignOut: () => void;
}

const THEME_MODES: ThemeMode[] = ['light', 'dark', 'system'];
const SUBTITLE_SIZES: SubtitleSize[] = ['small', 'medium', 'large'];
const SKIPS: SkipSeconds[] = [5, 10, 15, 30];
const SPEEDS: PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];

export default function SettingsPage({
  prefs,
  error,
  onDismissError,
  userEmail,
  onUpdatePrefs,
  onSignOut,
}: SettingsPageProps) {
  const resumeOn = prefs.resumeMode === 'auto';

  return (
    <div className="settings-page">
      <h1 className="page-title">Settings</h1>
      <ErrorBanner message={error} onDismiss={onDismissError} />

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
