import { useMemo, useState } from 'react';
import type { Movie, Progress } from '../api.ts';
import { groupHistoryItems } from '../catalog.ts';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { HistoryGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

type HistoryFilter = 'all' | 'in-progress' | 'completed';

const HISTORY_FILTERS: Array<{ value: HistoryFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
];

interface HistoryPageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onDismissError: () => void;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
  onClearProgress: (driveFileId: string) => void;
  onClearProgressMany: (driveFileIds: string[], label: string) => void;
}

export default function HistoryPage({
  movies,
  progress,
  favorites,
  error,
  onDismissError,
  onFavorite,
  onFavoriteGroup,
  onClearProgress,
  onClearProgressMany,
}: HistoryPageProps) {
  const [filter, setFilter] = useState<HistoryFilter>('all');

  const watchedMovies = useMemo(
    () => movies.filter((m) => Boolean(progress[m.drive_file_id])),
    [movies, progress],
  );

  const items = useMemo(() => {
    const filtered = watchedMovies.filter((m) => {
      const p = progress[m.drive_file_id];
      if (!p) return false;
      if (filter === 'in-progress') return !p.completed;
      if (filter === 'completed') return p.completed;
      return true;
    });
    return groupHistoryItems(filtered, progress);
  }, [watchedMovies, progress, filter]);

  return (
    <div className="page">
      <ErrorBanner message={error} onDismiss={onDismissError} />
      <div className="page-head">
        <h1 className="page-title">History</h1>
        {watchedMovies.length > 0 && (
          <div className="seg-inline" role="group" aria-label="Filter watch history">
            {HISTORY_FILTERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={filter === opt.value ? 'active' : ''}
                aria-pressed={filter === opt.value}
                onClick={() => setFilter(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {items.length ? (
        <HistoryGrid
          items={items}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
          onFavoriteGroup={onFavoriteGroup}
          onClearProgress={onClearProgress}
          onClearSeriesProgress={onClearProgressMany}
        />
      ) : watchedMovies.length > 0 ? (
        <div className="empty-state">
          <h2>No matching items</h2>
          <p>
            {filter === 'in-progress'
              ? 'You have no videos currently in progress.'
              : 'You have no completed videos yet.'}
          </p>
          <button className="btn" type="button" onClick={() => setFilter('all')}>
            Show all
          </button>
        </div>
      ) : (
        <div className="empty-state">
          <h2>No watch history yet</h2>
          <p>Movies you start playing will appear here.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
