import { useEffect, useState } from 'react';
import { posterSrc, type Movie, type Progress } from '../api.ts';
import { formatDuration } from '../playback.ts';
import { Link, routePath } from '../router.tsx';
import { Icon } from './Icons.tsx';

const formatMeta = (m: Movie) =>
  [m.year, formatDuration(m.duration_seconds)].filter(Boolean).join(' · ');

function Poster({ movie }: { movie: Movie }) {
  const src = posterSrc(movie);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        className="poster-img"
        loading="lazy"
        referrerPolicy="no-referrer"
        alt=""
        src={src}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div className="poster-placeholder" aria-hidden="true">
      <span className="poster-ph-title">{movie.title}</span>
    </div>
  );
}

interface MovieCardProps {
  movie: Movie;
  progress?: Progress;
  liked: boolean;
  onFavorite: (movie: Movie) => void;
}

export function MovieCard({ movie, progress, liked, onFavorite }: MovieCardProps) {
  const pct =
    progress && progress.duration_seconds > 0
      ? Math.min(100, Math.round((progress.position_seconds / progress.duration_seconds) * 100))
      : 0;
  const meta = formatMeta(movie);

  return (
    <article className="card">
      <div className="card-media">
        <Link
          className="card-btn"
          to={routePath({ name: 'watch', id: movie.drive_file_id })}
          aria-label={`Play ${movie.title}`}
        >
          <Poster movie={movie} />
          {progress && (
            <div className="card-progress">
              <span style={{ width: `${pct}%` }} />
            </div>
          )}
        </Link>
        <button
          className={liked ? 'card-fav liked' : 'card-fav'}
          type="button"
          aria-pressed={liked}
          aria-label={liked ? `Remove ${movie.title} from My List` : `Add ${movie.title} to My List`}
          onClick={() => onFavorite(movie)}
        >
          <Icon name={liked ? 'heartFill' : 'heart'} size={14} />
        </button>
      </div>
      <div className="card-info">
        <div className="card-title">{movie.title}</div>
        {meta && <div className="card-meta">{meta}</div>}
      </div>
    </article>
  );
}

interface MovieRowProps {
  title: string;
  list: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
}

export function MovieRow({ title, list, progress, favorites, onFavorite }: MovieRowProps) {
  if (!list.length) return null;
  return (
    <section className="row-sec">
      <h2>{title}</h2>
      <div className="row-track">
        {list.map((movie) => (
          <MovieCard
            key={movie.drive_file_id}
            movie={movie}
            progress={progress[movie.drive_file_id]}
            liked={favorites.has(movie.drive_file_id)}
            onFavorite={onFavorite}
          />
        ))}
      </div>
    </section>
  );
}

interface MovieGridProps {
  list: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
}

export function MovieGrid({ list, progress, favorites, onFavorite }: MovieGridProps) {
  return (
    <div className="grid">
      {list.map((movie) => (
        <MovieCard
          key={movie.drive_file_id}
          movie={movie}
          progress={progress[movie.drive_file_id]}
          liked={favorites.has(movie.drive_file_id)}
          onFavorite={onFavorite}
        />
      ))}
    </div>
  );
}
