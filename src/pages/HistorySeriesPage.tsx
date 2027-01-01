import { useMemo } from 'react';
import type { Movie, Progress } from '../api.ts';
import { formatEpisodeCode, getSeriesHistoryEpisodes } from '../catalog.ts';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { Icon } from '../components/Icons.tsx';
import { formatDuration } from '../playback.ts';
import { Link, routePath } from '../router.tsx';

interface HistorySeriesPageProps {
  series: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onDismissError: () => void;
  onFavorite: (movie: Movie) => void;
  onClearProgress: (driveFileId: string) => void;
  onClearProgressMany: (driveFileIds: string[], label: string) => void;
}

export default function HistorySeriesPage({
  series,
  movies,
  progress,
  favorites,
  error,
  onDismissError,
  onFavorite,
  onClearProgress,
  onClearProgressMany,
}: HistorySeriesPageProps) {
  const episodes = useMemo(
    () => getSeriesHistoryEpisodes(movies, progress, series),
    [movies, progress, series],
  );

  const title = episodes[0]?.series_name?.trim() || series;

  return (
    <div className="page">
      <ErrorBanner message={error} onDismiss={onDismissError} />

      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link to="/history">History</Link>
        <Icon name="chevronRight" size={14} />
        <span aria-current="page">{title}</span>
      </nav>

      <div className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          {episodes.length > 0 && (
            <p className="collection-meta">
              {episodes.length} watched episode{episodes.length === 1 ? '' : 's'}
            </p>
          )}
        </div>
        <div className="below-actions">
          <Link className="btn" to={routePath({ name: 'series', series: title })}>
            View series
          </Link>
          {episodes.length > 0 && (
            <button
              className="btn"
              type="button"
              onClick={() =>
                onClearProgressMany(
                  episodes.map((e) => e.drive_file_id),
                  title,
                )
              }
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      {episodes.length ? (
        <div className="episode-list">
          {episodes.map((ep) => {
            const p = progress[ep.drive_file_id];
            const pct =
              p && p.duration_seconds > 0
                ? Math.min(100, Math.round((p.position_seconds / p.duration_seconds) * 100))
                : 0;
            const liked = favorites.has(ep.drive_file_id);
            const code = formatEpisodeCode(ep.season, ep.episode);
            const dur = formatDuration(ep.duration_seconds);
            const status = p?.completed ? 'Watched' : p ? `${pct}%` : '';
            const meta = [dur, status].filter(Boolean).join(' · ');

            return (
              <div key={ep.drive_file_id} className="ep-row">
                <Link
                  className="ep-link"
                  to={routePath({ name: 'watch', id: ep.drive_file_id })}
                >
                  <span className="ep-num">{code || '—'}</span>
                  <div className="ep-body">
                    <div className="ep-title">{ep.title}</div>
                    {meta && <div className="ep-meta">{meta}</div>}
                    {p && (
                      <div className="ep-progress">
                        <span style={{ width: `${p.completed ? 100 : pct}%` }} />
                      </div>
                    )}
                  </div>
                </Link>
                <button
                  className="ico-btn"
                  type="button"
                  title="Remove from watch history"
                  aria-label={`Remove ${ep.title} from watch history`}
                  onClick={() => onClearProgress(ep.drive_file_id)}
                >
                  <Icon name="x" size={14} />
                </button>
                <button
                  className={liked ? 'ico-btn ep-fav liked' : 'ico-btn ep-fav'}
                  type="button"
                  aria-pressed={liked}
                  aria-label={liked ? `Remove ${ep.title} from My List` : `Add ${ep.title} to My List`}
                  onClick={() => onFavorite(ep)}
                >
                  <Icon name={liked ? 'heartFill' : 'heart'} size={15} />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty-state">
          <h2>No watched episodes</h2>
          <p>Watch history for this series is empty.</p>
          <div className="empty-actions">
            <Link to="/history" className="btn btn-pri">
              Back to History
            </Link>
            <Link to={routePath({ name: 'series', series: title })} className="btn">
              View series
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
