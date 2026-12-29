import type { Movie } from '../../api.ts';
import { isEpisode } from '../../catalog.ts';
import { Icon } from '../Icons.tsx';

interface StageOverlaysProps {
  buffering: boolean;
  playing: boolean;
  showCenterPlayPause: boolean;
  volHud: string | null;
  skipHud: { side: 'left' | 'right'; seconds: number } | null;
  showUpNextOverlay: boolean;
  nextItem: Movie | null;
  nextItemLabel: string;
  nextCountdown: number | null;
  onTogglePlay: () => void;
  onPlayNext: (movie: Movie) => void;
  onDismissUpNext: () => void;
}

export function StageOverlays({
  buffering,
  playing,
  showCenterPlayPause,
  volHud,
  skipHud,
  showUpNextOverlay,
  nextItem,
  nextItemLabel,
  nextCountdown,
  onTogglePlay,
  onPlayNext,
  onDismissUpNext,
}: StageOverlaysProps) {
  return (
    <>
      <div className="center-pulse">
        {buffering ? (
          <div className="center-spinner" aria-hidden="true" />
        ) : (
          <button
            type="button"
            className={showCenterPlayPause ? 'center-pulse-btn visible' : 'center-pulse-btn'}
            onClick={onTogglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
            aria-hidden={!showCenterPlayPause}
            tabIndex={showCenterPlayPause ? 0 : -1}
          >
            <Icon name={playing ? 'pause' : 'play'} size={24} />
          </button>
        )}
      </div>

      {volHud && (
        <div className="stage-hud" aria-live="polite">
          {volHud}
        </div>
      )}

      {skipHud && (
        <div className={`skip-hud ${skipHud.side}`} aria-live="polite">
          {skipHud.side === 'left' ? `-${skipHud.seconds}s` : `+${skipHud.seconds}s`}
        </div>
      )}

      {showUpNextOverlay && nextItem && (
        <div className="upnext-overlay" onPointerDown={(e) => e.stopPropagation()}>
          <div className="upnext-eyebrow">
            {nextCountdown !== null
              ? `Up next in ${nextCountdown}s`
              : isEpisode(nextItem)
                ? 'Next episode'
                : 'Up next'}
          </div>
          <div className="upnext-title">{nextItemLabel}</div>
          <div className="upnext-actions">
            <button
              type="button"
              className="btn btn-pri"
              onClick={() => onPlayNext(nextItem)}
            >
              Play now
            </button>
            <button
              type="button"
              className="btn"
              onClick={onDismissUpNext}
            >
              {nextCountdown !== null ? 'Cancel' : 'Dismiss'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
