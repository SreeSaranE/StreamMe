import type { Movie, Progress } from '../api.ts';
import Player from '../components/Player.tsx';
import type { Preferences } from '../preferences.ts';
import { goBack, Link, navigate, routePath } from '../router.tsx';

interface WatchPageProps {
  id: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  prefs: Preferences;
  onUpdatePrefs: (patch: Partial<Preferences>) => void;
  onNotify: (message: string) => void;
  onProgress: (p: Progress) => void;
  onClearProgress: (driveFileId: string) => void;
  onFavorite: (movie: Movie) => void;
}

export default function WatchPage({
  id,
  movies,
  progress,
  favorites,
  prefs,
  onUpdatePrefs,
  onNotify,
  onProgress,
  onClearProgress,
  onFavorite,
}: WatchPageProps) {
  const movie = movies.find((m) => m.drive_file_id === id);

  if (!movie) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div className="auth-mark" aria-hidden="true">S</div>
          <h1 className="sentence">Movie not found</h1>
          <p>This video is not available in your library.</p>
          <Link to="/" className="btn btn-pri auth-btn">
            Back to Home
          </Link>
        </div>
      </main>
    );
  }

  return (
    <Player
      movie={movie}
      movies={movies}
      progress={progress}
      saved={progress[movie.drive_file_id]}
      isFavorite={favorites.has(movie.drive_file_id)}
      prefs={prefs}
      onUpdatePrefs={onUpdatePrefs}
      onNotify={onNotify}
      onProgress={onProgress}
      onClearProgress={onClearProgress}
      onFavorite={onFavorite}
      onSelectMovie={(next) =>
        navigate(routePath({ name: 'watch', id: next.drive_file_id }), { replace: true })
      }
      onClose={() => goBack('/')}
    />
  );
}
