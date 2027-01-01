import { useEffect, useRef, useState } from 'react';
import type { Movie, OnlineSubtitleCandidate, SubtitleTrack } from '../../api.ts';
import { computeScrubPosition, formatTime } from '../../playback.ts';
import type { PlaybackSpeed, SubtitleSize } from '../../preferences.ts';
import { Icon } from '../Icons.tsx';
import { TracksMenu } from './TracksMenu.tsx';
import { SPEEDS, type AudioChoice } from './types.ts';

interface PlayerControlsProps {
  movieId: string;
  playing: boolean;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  volume: number;
  muted: boolean;
  speed: PlaybackSpeed;
  skipSeconds: number;
  isScrubbing: boolean;
  isFullscreen: boolean;
  nextItem: Movie | null;
  nextItemLabel: string;
  availableSubtitles: SubtitleTrack[];
  audioChoices: AudioChoice[];
  selectedSubId: string | null;
  selectedAudioKey: string;
  hasNonDefaultAudio: boolean;
  subtitleSize: SubtitleSize;
  tracksMenuOpen: boolean;
  speedMenuOpen: boolean;
  searchLang: string;
  searchingSubtitles: boolean;
  autoFetchingSubtitles: boolean;
  downloadingSubId: string | null;
  onlineCandidates: OnlineSubtitleCandidate[];
  onlineConfigured: boolean | null;
  onlineSearched: boolean;
  onlineError: string;
  onInteract: () => void;
  onScrubStart: () => void;
  onSeekTo: (time: number) => void;
  onTogglePlay: () => void;
  onSeekBy: (delta: number) => void;
  onSelectNext: (movie: Movie) => void;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleTracksMenu: () => void;
  onSelectAudio: (choice: AudioChoice) => void;
  onSelectSubtitle: (id: string | null) => void;
  onSubtitleSizeChange: (size: SubtitleSize) => void;
  onSearchLangChange: (lang: string) => void;
  onSearchOnline: (lang?: string, query?: string) => void;
  onDownloadOnline: (candidate: OnlineSubtitleCandidate) => void;
  onSaveOnlineLocal: (track: SubtitleTrack) => void;
  onDeleteOnline: (track: SubtitleTrack) => void;
  onToggleSpeedMenu: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onToggleFullscreen: () => void;
}

export function PlayerControls({
  movieId,
  playing,
  currentTime,
  duration,
  bufferedEnd,
  volume,
  muted,
  speed,
  skipSeconds,
  isScrubbing,
  isFullscreen,
  nextItem,
  nextItemLabel,
  availableSubtitles,
  audioChoices,
  selectedSubId,
  selectedAudioKey,
  hasNonDefaultAudio,
  subtitleSize,
  tracksMenuOpen,
  speedMenuOpen,
  searchLang,
  searchingSubtitles,
  autoFetchingSubtitles,
  downloadingSubId,
  onlineCandidates,
  onlineConfigured,
  onlineSearched,
  onlineError,
  onInteract,
  onScrubStart,
  onSeekTo,
  onTogglePlay,
  onSeekBy,
  onSelectNext,
  onToggleMute,
  onVolumeChange,
  onToggleTracksMenu,
  onSelectAudio,
  onSelectSubtitle,
  onSubtitleSizeChange,
  onSearchLangChange,
  onSearchOnline,
  onDownloadOnline,
  onSaveOnlineLocal,
  onDeleteOnline,
  onToggleSpeedMenu,
  onSpeedChange,
  onToggleFullscreen,
}: PlayerControlsProps) {
  const scrubberRef = useRef<HTMLDivElement>(null);
  const [scrubTip, setScrubTip] = useState<{ pct: number; time: number } | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);

  useEffect(() => {
    if (!isScrubbing) setScrubTip(null);
  }, [isScrubbing, movieId]);

  const remaining = Math.max(0, duration - currentTime);
  const primaryTime = showRemaining ? `-${formatTime(remaining)}` : formatTime(currentTime);
  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div className="stage-controls" onPointerDown={onInteract}>
      <div className="scrub-meta">
        <span>{primaryTime}</span>
        <span>{formatTime(duration)}</span>
      </div>
      <div
        ref={scrubberRef}
        className={isScrubbing ? 'scrubber is-scrubbing' : 'scrubber'}
        onPointerMove={(e) => {
          if (e.pointerType !== 'mouse' || isScrubbing) return;
          const rect = e.currentTarget.getBoundingClientRect();
          setScrubTip(computeScrubPosition(e.clientX, rect.left, rect.width, duration));
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !isScrubbing) setScrubTip(null);
        }}
      >
        <div className="scrub-track">
          <div className="scrub-buf" style={{ width: `${bufferedPct}%` }} />
          <div className="scrub-fill" style={{ width: `${playedPct}%` }} />
        </div>
        <input
          className="scrub-input"
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(currentTime, duration || 0)}
          aria-label="Seek timeline"
          onPointerDown={(e) => {
            onScrubStart();
            const rect = scrubberRef.current?.getBoundingClientRect();
            if (rect) {
              setScrubTip(computeScrubPosition(e.clientX, rect.left, rect.width, duration));
            }
          }}
          onChange={(e) => {
            const next = Number(e.target.value);
            onSeekTo(next);
            if (isScrubbing && duration > 0) {
              setScrubTip({
                pct: Math.max(0, Math.min(100, (next / duration) * 100)),
                time: next,
              });
            } else {
              onInteract();
            }
          }}
        />
        {scrubTip && (
          <div
            className="scrub-tip"
            style={{ left: `clamp(26px, ${scrubTip.pct}%, calc(100% - 26px))` }}
          >
            {formatTime(scrubTip.time)}
          </div>
        )}
      </div>

      <div className="ctrl-row">
        <div className="ctrl-grp">
          <button
            className="p-btn"
            type="button"
            onClick={onTogglePlay}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            <Icon name={playing ? 'pause' : 'play'} size={17} />
          </button>
          <button
            className="p-btn"
            type="button"
            onClick={() => onSeekBy(-skipSeconds)}
            title={`Back ${skipSeconds}s (← / J)`}
            aria-label={`Back ${skipSeconds} seconds`}
          >
            <Icon name="rewind" size={16} />
          </button>
          <button
            className="p-btn"
            type="button"
            onClick={() => onSeekBy(skipSeconds)}
            title={`Forward ${skipSeconds}s (→ / L)`}
            aria-label={`Forward ${skipSeconds} seconds`}
          >
            <Icon name="forward" size={16} />
          </button>
          {nextItem && (
            <button
              className="p-btn"
              type="button"
              onClick={() => onSelectNext(nextItem)}
              aria-label={`Play next: ${nextItemLabel}`}
              title={`Next: ${nextItemLabel} (Shift+N)`}
            >
              <Icon name="skipNext" size={16} />
            </button>
          )}
          <div className="vol-wrap">
            <button
              className="p-btn"
              type="button"
              onClick={onToggleMute}
              title={muted || volume === 0 ? 'Unmute (M)' : 'Mute (M)'}
              aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
            >
              <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={16} />
            </button>
            <input
              className="vol-slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => onVolumeChange(Number(e.target.value))}
            />
          </div>
          <button
            type="button"
            className="time-display"
            title="Toggle remaining time"
            onClick={() => setShowRemaining((prev) => !prev)}
          >
            {primaryTime} / {formatTime(duration)}
          </button>
        </div>

        <div className="ctrl-grp">
          <TracksMenu
            movieId={movieId}
            availableSubtitles={availableSubtitles}
            audioChoices={audioChoices}
            selectedSubId={selectedSubId}
            selectedAudioKey={selectedAudioKey}
            hasNonDefaultAudio={hasNonDefaultAudio}
            subtitleSize={subtitleSize}
            menuOpen={tracksMenuOpen}
            searchLang={searchLang}
            searchingSubtitles={searchingSubtitles}
            autoFetchingSubtitles={autoFetchingSubtitles}
            downloadingSubId={downloadingSubId}
            onlineCandidates={onlineCandidates}
            onlineConfigured={onlineConfigured}
            onlineSearched={onlineSearched}
            onlineError={onlineError}
            onToggleMenu={onToggleTracksMenu}
            onSelectAudio={onSelectAudio}
            onSelectSubtitle={onSelectSubtitle}
            onSubtitleSizeChange={onSubtitleSizeChange}
            onSearchLangChange={onSearchLangChange}
            onSearchOnline={onSearchOnline}
            onDownloadOnline={onDownloadOnline}
            onSaveOnlineLocal={onSaveOnlineLocal}
            onDeleteOnline={onDeleteOnline}
          />
          <div className="speed-wrap">
            <button
              className="p-btn speed-btn"
              type="button"
              title="Playback speed (< / >)"
              aria-label="Playback speed"
              aria-expanded={speedMenuOpen}
              onClick={(e) => {
                e.stopPropagation();
                onToggleSpeedMenu();
              }}
            >
              {speed}x
            </button>
            {speedMenuOpen && (
              <div className="speed-menu" onClick={(e) => e.stopPropagation()}>
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={speed === s ? 'active' : ''}
                    onClick={() => onSpeedChange(s)}
                  >
                    <span>{s}x</span>
                    {speed === s && <Icon name="check" size={14} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className="p-btn"
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            <Icon name={isFullscreen ? 'minimize' : 'expand'} size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
