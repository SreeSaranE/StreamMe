import type { Movie, Progress } from '../api.ts';
import { formatYearRange, isEpisode, sortMoviesChronologically } from '../catalog.ts';
import { MovieGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface CollectionPageProps {
  collection: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
}

export default function CollectionPage({
  collection,
  movies,
  progress,
  favorites,
  error,
  onFavorite,
}: CollectionPageProps) {
  const key = collection.trim().toLowerCase();
  const list = sortMoviesChronologically(
    movies.filter((m) => !isEpisode(m) && m.collection_name?.trim().toLowerCase() === key),
  );
  const title = list[0]?.collection_name?.trim() || collection;
  const span = formatYearRange(list);
  const meta = list.length
    ? [span, `${list.length} movie${list.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
    : '';

  return (
    <div className="page">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      <h1 className="page-title">{title}</h1>
      {meta && <p className="collection-meta">{meta}</p>}
      {list.length ? (
        <MovieGrid
          list={list}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
        />
      ) : (
        <div className="empty-state">
          <h2>Collection not found</h2>
          <p>No movies are currently in this collection.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
