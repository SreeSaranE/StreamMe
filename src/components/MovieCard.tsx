import { useEffect, useState } from 'react';
import { posterSrc, type Movie, type Progress } from '../api.ts';
import {
  EXTRA_SEASON,
  formatEpisodeCode,
  formatYearRange,
  isEpisode,
  isExtraEpisode,
  isGroupFavorited,
  type BrowseItem,
  type CollectionItem,
  type SeriesItem,
} from '../catalog.ts';
import { formatDuration } from '../playback.ts';
import { Link, routePath } from '../router.tsx';
import { Icon } from './Icons.tsx';

const formatMeta = (m: Movie) => {
  if (isEpisode(m)) {
    const code = formatEpisodeCode(m.season, m.episode);
    return [code, m.episode_title || formatDuration(m.duration_seconds)]
      .filter(Boolean)
      .join(' · ');
  }
  return [m.year, formatDuration(m.duration_seconds)].filter(Boolean).join(' · ');
};

function Poster({ movie, fallbackTitle }: { movie: Movie; fallbackTitle?: string }) {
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
      <span className="poster-ph-title">{fallbackTitle ?? movie.title}</span>
    </div>
  );
}

interface MovieCardProps {
  movie: Movie;
  progress?: Progress;
  liked: boolean;
  onFavorite: (movie: Movie) => void;
  onClearProgress?: (driveFileId: string) => void;
}

function MovieCard({ movie, progress, liked, onFavorite, onClearProgress }: MovieCardProps) {
  const pct =
    progress && progress.duration_seconds > 0
      ? Math.min(100, Math.round((progress.position_seconds / progress.duration_seconds) * 100))
      : 0;
  const displayTitle = isEpisode(movie) ? movie.series_name || movie.title : movie.title;
  const meta = formatMeta(movie);

  return (
    <article className="card">
      <div className="card-media">
        <Link
          className="card-btn"
          to={routePath({ name: 'watch', id: movie.drive_file_id })}
          aria-label={`Play ${displayTitle}`}
        >
          <Poster movie={movie} fallbackTitle={displayTitle} />
          {progress && (
            <div className="card-progress">
              <span style={{ width: `${pct}%` }} />
            </div>
          )}
        </Link>
        {progress && onClearProgress && (
          <button
            className="card-remove"
            type="button"
            title="Remove from watch history"
            aria-label={`Remove ${displayTitle} from watch history`}
            onClick={() => onClearProgress(movie.drive_file_id)}
          >
            <Icon name="x" size={14} />
          </button>
        )}
        <button
          className={liked ? 'card-fav liked' : 'card-fav'}
          type="button"
          aria-pressed={liked}
          aria-label={liked ? `Remove ${displayTitle} from My List` : `Add ${displayTitle} to My List`}
          onClick={() => onFavorite(movie)}
        >
          <Icon name={liked ? 'heartFill' : 'heart'} size={14} />
        </button>
      </div>
      <div className="card-info">
        <div className="card-title">{displayTitle}</div>
        {meta && <div className="card-meta">{meta}</div>}
      </div>
    </article>
  );
}

function CollectionCard({
  item,
  liked,
  onFavoriteGroup,
}: {
  item: CollectionItem;
  liked: boolean;
  onFavoriteGroup?: (movies: Movie[], label: string) => void;
}) {
  const count = item.movies.length;
  const countLabel = `${count} movie${count === 1 ? '' : 's'}`;
  const span = formatYearRange(item.movies);
  const meta = span ? `${span} · ${countLabel}` : countLabel;

  return (
    <article className="card">
      <div className="card-media">
        <Link
          className="card-btn"
          to={routePath({ name: 'collection', collection: item.name })}
          aria-label={`Open ${item.name} collection`}
        >
          <Poster movie={item.posterMovie} fallbackTitle={item.name} />
          <span className="card-badge">{countLabel}</span>
        </Link>
        {onFavoriteGroup && (
          <button
            className={liked ? 'card-fav liked' : 'card-fav'}
            type="button"
            aria-pressed={liked}
            aria-label={liked ? `Remove ${item.name} from My List` : `Add ${item.name} to My List`}
            onClick={() => onFavoriteGroup(item.movies, item.name)}
          >
            <Icon name={liked ? 'heartFill' : 'heart'} size={14} />
          </button>
        )}
      </div>
      <div className="card-info">
        <div className="card-title">{item.name}</div>
        <div className="card-meta">{meta}</div>
      </div>
    </article>
  );
}

function SeriesCard({
  item,
  liked,
  onFavoriteGroup,
}: {
  item: SeriesItem;
  liked: boolean;
  onFavoriteGroup?: (movies: Movie[], label: string) => void;
}) {
  const regularSeasons = item.seasons.filter((s) => s !== EXTRA_SEASON).length;
  const extraCount = item.episodes.filter(isExtraEpisode).length;
  const regularEpCount = item.episodes.length - extraCount;
  const badge =
    regularSeasons > 1
      ? `${regularSeasons} seasons`
      : regularEpCount > 0
        ? `${regularEpCount} ep`
        : `${extraCount} extra`;
  const metaParts: string[] = [];
  if (regularSeasons > 1) {
    metaParts.push(`${regularSeasons} seasons`);
    metaParts.push(extraCount > 0 ? `${regularEpCount} ep` : `${regularEpCount} episodes`);
  } else if (regularEpCount > 0) {
    metaParts.push(`${regularEpCount} episode${regularEpCount === 1 ? '' : 's'}`);
  }
  if (extraCount > 0) {
    metaParts.push(`${extraCount} extra${extraCount === 1 ? '' : 's'}`);
  }
  const meta = metaParts.join(' · ');

  return (
    <article className="card">
      <div className="card-media">
        <Link
          className="card-btn"
          to={routePath({ name: 'series', series: item.name })}
          aria-label={`Open ${item.name} series`}
        >
          <Poster movie={item.posterMovie} fallbackTitle={item.name} />
          <span className="card-badge">{badge}</span>
        </Link>
        {onFavoriteGroup && (
          <button
            className={liked ? 'card-fav liked' : 'card-fav'}
            type="button"
            aria-pressed={liked}
            aria-label={liked ? `Remove ${item.name} from My List` : `Add ${item.name} to My List`}
            onClick={() => onFavoriteGroup(item.episodes, item.name)}
          >
            <Icon name={liked ? 'heartFill' : 'heart'} size={14} />
          </button>
        )}
      </div>
      <div className="card-info">
        <div className="card-title">{item.name}</div>
        <div className="card-meta">{meta}</div>
      </div>
    </article>
  );
}

function renderBrowseItem(
  item: BrowseItem,
  progress: Record<string, Progress>,
  favorites: Set<string>,
  onFavorite: (movie: Movie) => void,
  onFavoriteGroup?: (movies: Movie[], label: string) => void,
) {
  if (item.kind === 'collection') {
    return (
      <CollectionCard
        key={`collection:${item.name}`}
        item={item}
        liked={isGroupFavorited(item.movies, favorites)}
        onFavoriteGroup={onFavoriteGroup}
      />
    );
  }
  if (item.kind === 'series') {
    return (
      <SeriesCard
        key={`series:${item.name}`}
        item={item}
        liked={isGroupFavorited(item.episodes, favorites)}
        onFavoriteGroup={onFavoriteGroup}
      />
    );
  }
  const m = item.movie;
  return (
    <MovieCard
      key={m.drive_file_id}
      movie={m}
      progress={progress[m.drive_file_id]}
      liked={favorites.has(m.drive_file_id)}
      onFavorite={onFavorite}
    />
  );
}

interface MovieRowProps {
  title: string;
  list: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onClearProgress?: (driveFileId: string) => void;
}

export function MovieRow({
  title,
  list,
  progress,
  favorites,
  onFavorite,
  onClearProgress,
}: MovieRowProps) {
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
            onClearProgress={onClearProgress}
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
  onClearProgress?: (driveFileId: string) => void;
}

export function MovieGrid({
  list,
  progress,
  favorites,
  onFavorite,
  onClearProgress,
}: MovieGridProps) {
  return (
    <div className="grid">
      {list.map((movie) => (
        <MovieCard
          key={movie.drive_file_id}
          movie={movie}
          progress={progress[movie.drive_file_id]}
          liked={favorites.has(movie.drive_file_id)}
          onFavorite={onFavorite}
          onClearProgress={onClearProgress}
        />
      ))}
    </div>
  );
}

interface BrowseRowProps {
  title: string;
  items: BrowseItem[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup?: (movies: Movie[], label: string) => void;
}

export function BrowseRow({
  title,
  items,
  progress,
  favorites,
  onFavorite,
  onFavoriteGroup,
}: BrowseRowProps) {
  if (!items.length) return null;
  return (
    <section className="row-sec">
      <h2>{title}</h2>
      <div className="row-track">
        {items.map((item) =>
          renderBrowseItem(item, progress, favorites, onFavorite, onFavoriteGroup),
        )}
      </div>
    </section>
  );
}

interface BrowseGridProps {
  items: BrowseItem[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup?: (movies: Movie[], label: string) => void;
}

export function BrowseGrid({
  items,
  progress,
  favorites,
  onFavorite,
  onFavoriteGroup,
}: BrowseGridProps) {
  return (
    <div className="grid">
      {items.map((item) =>
        renderBrowseItem(item, progress, favorites, onFavorite, onFavoriteGroup),
      )}
    </div>
  );
}
