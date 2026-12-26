import type { Movie, Progress } from '../api.ts';
import { groupBrowseItems } from '../catalog.ts';
import { BrowseGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface FolderPageProps {
  folder: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
}

export default function FolderPage({
  folder,
  movies,
  progress,
  favorites,
  error,
  onFavorite,
}: FolderPageProps) {
  const items = groupBrowseItems(movies.filter((m) => m.folder === folder));

  return (
    <div className="page">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      <h1 className="page-title">{folder}</h1>
      {items.length ? (
        <BrowseGrid
          items={items}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
        />
      ) : (
        <div className="empty-state">
          <h2>Folder is empty</h2>
          <p>Add videos to this folder in Google Drive and refresh.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
