import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
  type HistoryItem,
  type HistorySeriesItem,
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
          {progress?.completed && (
            <span className="card-badge card-watched">
              <Icon name="check" size={11} />
              <span>Watched</span>
            </span>
          )}
          {progress && (
            <div className="card-progress">
              <span style={{ width: `${progress.completed ? 100 : pct}%` }} />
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
        <div className="card-title" title={displayTitle}>{displayTitle}</div>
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
        <div className="card-title" title={item.name}>{item.name}</div>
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
        <div className="card-title" title={item.name}>{item.name}</div>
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

function HorizontalRow({
  title,
  to,
  children,
}: {
  title: string;
  to?: string;
  children: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    updateScrollState();
    el.addEventListener('scroll', updateScrollState, { passive: true });
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateScrollState);
      ro.observe(el);
    }
    window.addEventListener('resize', updateScrollState);
    return () => {
      el.removeEventListener('scroll', updateScrollState);
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState, children]);

  const scrollByDir = useCallback((dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  }, []);

  const wrapClass = [
    'row-track-wrap',
    canLeft ? 'can-left' : '',
    canRight ? 'can-right' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className="row-sec">
      {to ? (
        <div className="row-head">
          <Link className="row-title-link" to={to}>
            <h2>{title}</h2>
            <Icon name="chevronRight" size={16} />
          </Link>
        </div>
      ) : (
        <h2>{title}</h2>
      )}
      <div className={wrapClass}>
        {canLeft && (
          <button
            type="button"
            className="row-scroll prev"
            aria-label={`Scroll ${title} left`}
            onClick={() => scrollByDir(-1)}
          >
            <Icon name="chevronLeft" size={18} />
          </button>
        )}
        <div className="row-track" ref={trackRef}>
          {children}
        </div>
        {canRight && (
          <button
            type="button"
            className="row-scroll next"
            aria-label={`Scroll ${title} right`}
            onClick={() => scrollByDir(1)}
          >
            <Icon name="chevronRight" size={18} />
          </button>
        )}
      </div>
    </section>
  );
}

interface MovieRowProps {
  title: string;
  to?: string;
  list: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onClearProgress?: (driveFileId: string) => void;
}

export function MovieRow({
  title,
  to,
  list,
  progress,
  favorites,
  onFavorite,
  onClearProgress,
}: MovieRowProps) {
  if (!list.length) return null;
  return (
    <HorizontalRow title={title} to={to}>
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
    </HorizontalRow>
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
  to?: string;
  items: BrowseItem[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup?: (movies: Movie[], label: string) => void;
}

export function BrowseRow({
  title,
  to,
  items,
  progress,
  favorites,
  onFavorite,
  onFavoriteGroup,
}: BrowseRowProps) {
  if (!items.length) return null;
  return (
    <HorizontalRow title={title} to={to}>
      {items.map((item) =>
        renderBrowseItem(item, progress, favorites, onFavorite, onFavoriteGroup),
      )}
    </HorizontalRow>
  );
}

function HistorySeriesCard({
  item,
  progress,
  liked,
  onFavoriteGroup,
  onClearSeriesProgress,
}: {
  item: HistorySeriesItem;
  progress: Record<string, Progress>;
  liked: boolean;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
  onClearSeriesProgress?: (driveFileIds: string[], label: string) => void;
}) {
  const latestProg = progress[item.latestEpisode.drive_file_id];
  const pct =
    latestProg && latestProg.duration_seconds > 0
      ? Math.min(100, Math.round((latestProg.position_seconds / latestProg.duration_seconds) * 100))
      : 0;
  const code = formatEpisodeCode(item.latestEpisode.season, item.latestEpisode.episode);
  const status = latestProg?.completed ? 'Watched' : latestProg ? `${pct}%` : '';
  const meta = [code, status].filter(Boolean).join(' · ');
  const countLabel = `${item.episodes.length} watched`;

  return (
    <article className="card">
      <div className="card-media">
        <Link
          className="card-btn"
          to={routePath({ name: 'history-series', series: item.name })}
          aria-label={`Open ${item.name} watch history`}
        >
          <Poster movie={item.posterMovie} fallbackTitle={item.name} />
          <span className="card-badge">{countLabel}</span>
          {latestProg && (
            <div className="card-progress">
              <span style={{ width: `${latestProg.completed ? 100 : pct}%` }} />
            </div>
          )}
        </Link>
        {onClearSeriesProgress && (
          <button
            className="card-remove"
            type="button"
            title={`Remove ${item.name} from watch history`}
            aria-label={`Remove ${item.name} from watch history`}
            onClick={() =>
              onClearSeriesProgress(
                item.episodes.map((e) => e.drive_file_id),
                item.name,
              )
            }
          >
            <Icon name="x" size={14} />
          </button>
        )}
        <button
          className={liked ? 'card-fav liked' : 'card-fav'}
          type="button"
          aria-pressed={liked}
          aria-label={liked ? `Remove ${item.name} from My List` : `Add ${item.name} to My List`}
          onClick={() => onFavoriteGroup(item.episodes, item.name)}
        >
          <Icon name={liked ? 'heartFill' : 'heart'} size={14} />
        </button>
      </div>
      <div className="card-info">
        <div className="card-title" title={item.name}>{item.name}</div>
        {meta && <div className="card-meta">{meta}</div>}
      </div>
    </article>
  );
}

interface HistoryGridProps {
  items: HistoryItem[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
  onClearProgress: (driveFileId: string) => void;
  onClearSeriesProgress: (driveFileIds: string[], label: string) => void;
}

export function HistoryGrid({
  items,
  progress,
  favorites,
  onFavorite,
  onFavoriteGroup,
  onClearProgress,
  onClearSeriesProgress,
}: HistoryGridProps) {
  return (
    <div className="grid">
      {items.map((item) => {
        if (item.kind === 'series') {
          return (
            <HistorySeriesCard
              key={`history-series:${item.name}`}
              item={item}
              progress={progress}
              liked={isGroupFavorited(item.episodes, favorites)}
              onFavoriteGroup={onFavoriteGroup}
              onClearSeriesProgress={onClearSeriesProgress}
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
            onClearProgress={onClearProgress}
          />
        );
      })}
    </div>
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
