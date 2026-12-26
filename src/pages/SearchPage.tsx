import type { Movie, Progress } from '../api.ts';
import { MovieGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface SearchPageProps {
  query: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
}

export default function SearchPage({
  query,
  movies,
  progress,
  favorites,
  error,
  onFavorite,
}: SearchPageProps) {
  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  const list = trimmed
    ? movies.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.folder.toLowerCase().includes(q) ||
          (m.year != null && String(m.year).includes(q)),
      )
    : [];

  return (
    <div className="page">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      <h1 className="page-title">{trimmed ? `Results for “${trimmed}”` : 'Search'}</h1>
      {!trimmed ? (
        <div className="empty-state">
          <h2>Search your library</h2>
          <p>Type a movie title, folder, or year above.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      ) : list.length ? (
        <MovieGrid
          list={list}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
        />
      ) : (
        <div className="empty-state">
          <h2>No matches</h2>
          <p>Try another title or year.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
