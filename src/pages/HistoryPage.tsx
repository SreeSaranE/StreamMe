import type { Movie, Progress } from '../api.ts';
import { MovieGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface HistoryPageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
  onClearProgress: (driveFileId: string) => void;
}

export default function HistoryPage({
  movies,
  progress,
  favorites,
  error,
  onFavorite,
  onClearProgress,
}: HistoryPageProps) {
  const list = movies
    .filter((m) => progress[m.drive_file_id])
    .sort((a, b) =>
      (progress[b.drive_file_id]?.updated_at ?? '').localeCompare(
        progress[a.drive_file_id]?.updated_at ?? '',
      ),
    );

  return (
    <div className="page">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      <h1 className="page-title">History</h1>
      {list.length ? (
        <MovieGrid
          list={list}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
          onClearProgress={onClearProgress}
        />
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
