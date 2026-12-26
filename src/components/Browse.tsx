import { useState } from 'react';
import { driveUrl, type Movie, type Progress } from '../api.ts';

interface Props {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  syncing: boolean;
  error: string;
  onPlay: (m: Movie) => void;
  onFavorite: (m: Movie) => void;
  onSync: () => void;
  onSignOut: () => void;
}

export default function Browse(props: Props) {
  const { movies, progress, favorites, syncing, error, onPlay, onSync, onSignOut } = props;
  const [query, setQuery] = useState('');

  const byRecent = (a: Movie, b: Movie) =>
    progress[b.drive_file_id].updated_at.localeCompare(progress[a.drive_file_id].updated_at);
  const started = movies.filter((m) => progress[m.drive_file_id]).sort(byRecent);
  const continuing = started.filter((m) => !progress[m.drive_file_id].completed);
  const recent = [...movies].sort((a, b) => b.added_at.localeCompare(a.added_at)).slice(0, 20);
  const folders = [...new Set(movies.map((m) => m.folder).filter(Boolean))].sort();
  const hero = continuing[0] ?? recent[0];

  const rows: [string, Movie[]][] = query
    ? [['Results', movies.filter((m) => m.title.toLowerCase().includes(query.toLowerCase()))]]
    : [
        ['Continue Watching', continuing],
        ['My List', movies.filter((m) => favorites.has(m.drive_file_id))],
        ['Recently Added', recent],
        ['Watch History', started],
        ...folders.map((f): [string, Movie[]] => [f, movies.filter((m) => m.folder === f)]),
        ['All Movies', movies],
      ];

  return (
    <>
      <header>
        <strong>MY MEDIA</strong>
        <input type="search" placeholder="Search" aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button onClick={onSync} disabled={syncing}>{syncing ? 'Scanning…' : 'Refresh'}</button>
        <button onClick={onSignOut}>Sign out</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!movies.length && !syncing && <p className="center">No videos yet. Add files to your Drive “media” folder, then tap Refresh.</p>}

      {!query && hero && (
        <section className="hero">
          <Poster movie={hero} />
          <div>
            <h1>{hero.title}</h1>
            <p>{meta(hero)}</p>
            <button className="primary" onClick={() => onPlay(hero)}>
              {continuing[0] === hero ? '▶ Resume' : '▶ Play'}
            </button>
          </div>
        </section>
      )}

      {rows.filter(([, list]) => list.length).map(([name, list]) => (
        <section key={name}>
          <h2>{name}</h2>
          <div className="row">
            {list.map((m) => <Card key={m.drive_file_id} movie={m} {...props} />)}
          </div>
        </section>
      ))}
      {query && !rows[0][1].length && <p className="center">No matches.</p>}
    </>
  );
}

const meta = (m: Movie) =>
  [m.year, m.duration_seconds && `${Math.round(m.duration_seconds / 60)} min`, `${(m.size / 1e9).toFixed(1)} GB`]
    .filter(Boolean).join(' · ');

function Poster({ movie }: { movie: Movie }) {
  return movie.poster_file_id
    ? <img className="poster" loading="lazy" alt="" src={driveUrl(movie.poster_file_id, movie.poster_mime_type!)} />
    : <span className="poster placeholder">{movie.title}</span>;
}

function Card({ movie, progress, favorites, onPlay, onFavorite }: Props & { movie: Movie }) {
  const p = progress[movie.drive_file_id];
  const liked = favorites.has(movie.drive_file_id);
  return (
    <article>
      <button className="thumb" onClick={() => onPlay(movie)} aria-label={`Play ${movie.title}`}>
        <Poster movie={movie} />
        {p && <progress max={p.duration_seconds} value={p.position_seconds} />}
      </button>
      <button
        className="fav"
        aria-pressed={liked}
        aria-label={liked ? `Remove ${movie.title} from My List` : `Add ${movie.title} to My List`}
        onClick={() => onFavorite(movie)}
      >
        {liked ? '♥' : '♡'}
      </button>
      <p>{movie.title}</p>
      <small>{meta(movie)}</small>
    </article>
  );
}
