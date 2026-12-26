import type { Movie, Progress } from '../api.ts';
import { getContinueWatching, groupBrowseItems } from '../catalog.ts';
import { BrowseRow, MovieRow } from '../components/MovieCard.tsx';

interface HomePageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  syncing: boolean;
  error: string;
  onFavorite: (movie: Movie) => void;
  onSync: () => void;
}

export default function HomePage({
  movies,
  progress,
  favorites,
  syncing,
  error,
  onFavorite,
  onSync,
}: HomePageProps) {
  const errorBanner = error ? (
    <div className="banner-error" role="alert">
      {error}
    </div>
  ) : null;

  if (!movies.length && !syncing) {
    return (
      <div className="page">
        {errorBanner}
        <div className="empty-state">
          <h2>No videos yet</h2>
          <p>Add files to your Drive media folder.</p>
          <button className="btn btn-pri" type="button" onClick={onSync}>
            Sync library
          </button>
        </div>
      </div>
    );
  }

  const continuing = getContinueWatching(movies, progress);
  const myList = movies.filter((m) => favorites.has(m.drive_file_id));
  const folders = [...new Set(movies.map((m) => m.folder).filter(Boolean))].sort();
  const rootItems = groupBrowseItems(movies.filter((m) => !m.folder));

  return (
    <div className="page">
      {errorBanner}
      <MovieRow
        title="Continue Watching"
        list={continuing}
        progress={progress}
        favorites={favorites}
        onFavorite={onFavorite}
      />
      <MovieRow
        title="My List"
        list={myList}
        progress={progress}
        favorites={favorites}
        onFavorite={onFavorite}
      />
      {folders.map((folder) => (
        <BrowseRow
          key={folder}
          title={folder}
          items={groupBrowseItems(movies.filter((m) => m.folder === folder))}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
        />
      ))}
      <BrowseRow
        title="Library"
        items={rootItems}
        progress={progress}
        favorites={favorites}
        onFavorite={onFavorite}
      />
    </div>
  );
}
