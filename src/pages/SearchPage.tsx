import type { Movie, Progress } from '../api.ts';
import { groupBrowseItems } from '../catalog.ts';
import { BrowseGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface SearchPageProps {
  query: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
}

export default function SearchPage({
  query,
  movies,
  progress,
  favorites,
  error,
  onFavorite,
  onFavoriteGroup,
}: SearchPageProps) {
  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  const list = trimmed
    ? movies.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.folder.toLowerCase().includes(q) ||
          (m.collection_name?.toLowerCase().includes(q) ?? false) ||
          (m.series_name?.toLowerCase().includes(q) ?? false) ||
          (m.episode_title?.toLowerCase().includes(q) ?? false) ||
          (m.year != null && String(m.year).includes(q)),
      )
    : [];
  const items = groupBrowseItems(list);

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
          <p>Type a movie title, series, collection, folder, or year above.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      ) : items.length ? (
        <BrowseGrid
          items={items}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
          onFavoriteGroup={onFavoriteGroup}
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
