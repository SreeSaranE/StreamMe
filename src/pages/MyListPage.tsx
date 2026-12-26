import type { Movie, Progress } from '../api.ts';
import { MovieGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface MyListPageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
}

export default function MyListPage({
  movies,
  progress,
  favorites,
  error,
  onFavorite,
}: MyListPageProps) {
  const list = movies.filter((m) => favorites.has(m.drive_file_id));

  return (
    <div className="page">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      <h1 className="page-title">My List</h1>
      {list.length ? (
        <MovieGrid
          list={list}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
        />
      ) : (
        <div className="empty-state">
          <h2>Your list is empty</h2>
          <p>Save movies with the heart button to find them here.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
