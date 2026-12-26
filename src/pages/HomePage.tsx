import type { Movie, Progress } from '../api.ts';
import { MovieRow } from '../components/MovieCard.tsx';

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

  const byRecent = (a: Movie, b: Movie) =>
    (progress[b.drive_file_id]?.updated_at ?? '').localeCompare(
      progress[a.drive_file_id]?.updated_at ?? '',
    );

  const continuing = movies
    .filter((m) => progress[m.drive_file_id] && !progress[m.drive_file_id].completed)
    .sort(byRecent);
  const myList = movies.filter((m) => favorites.has(m.drive_file_id));
  const folders = [...new Set(movies.map((m) => m.folder).filter(Boolean))].sort();
  const rootMovies = movies.filter((m) => !m.folder);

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
        <MovieRow
          key={folder}
          title={folder}
          list={movies.filter((m) => m.folder === folder)}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
        />
      ))}
      <MovieRow
        title="Library"
        list={rootMovies}
        progress={progress}
        favorites={favorites}
        onFavorite={onFavorite}
      />
    </div>
  );
}
