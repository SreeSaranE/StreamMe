import type { Movie, Progress } from '../api.ts';
import { getMyListItems } from '../catalog.ts';
import { BrowseGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface MyListPageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
}

export default function MyListPage({
  movies,
  progress,
  favorites,
  error,
  onFavorite,
  onFavoriteGroup,
}: MyListPageProps) {
  const items = getMyListItems(movies, favorites);

  return (
    <div className="page">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      <h1 className="page-title">My List</h1>
      {items.length ? (
        <BrowseGrid
          items={items}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
          onFavoriteGroup={onFavoriteGroup}
        />
      ) : (
        <div className="empty-state">
          <h2>Your list is empty</h2>
          <p>Save movies, series, or collections with the heart button to find them here.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
