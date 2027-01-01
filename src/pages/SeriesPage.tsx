import { useEffect, useMemo, useState } from 'react';
import { posterSrc, type Movie, type Progress } from '../api.ts';
import {
  EXTRA_SEASON,
  formatEpisodeCode,
  formatSeasonLabel,
  getNextSeriesEpisode,
  isEpisode,
  isExtraEpisode,
  isGroupFavorited,
  sortEpisodes,
  sortSeasons,
} from '../catalog.ts';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { Icon } from '../components/Icons.tsx';
import { formatDuration } from '../playback.ts';
import { Link, routePath } from '../router.tsx';

interface SeriesPageProps {
  series: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onDismissError: () => void;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
  onClearProgress: (driveFileId: string) => void;
}

export default function SeriesPage({
  series,
  movies,
  progress,
  favorites,
  error,
  onDismissError,
  onFavorite,
  onFavoriteGroup,
  onClearProgress,
}: SeriesPageProps) {
  const key = series.trim().toLowerCase();
  const episodes = useMemo(
    () =>
      sortEpisodes(
        movies.filter((m) => isEpisode(m) && m.series_name?.trim().toLowerCase() === key),
      ),
    [movies, key],
  );

  const seasons = useMemo(
    () => sortSeasons([...new Set(episodes.map((e) => e.season ?? 1))]),
    [episodes],
  );

  const nextEpisode = useMemo(
    () => getNextSeriesEpisode(episodes, progress),
    [episodes, progress],
  );

  const [activeSeason, setActiveSeason] = useState<number>(() => nextEpisode?.season ?? seasons[0] ?? 1);

  useEffect(() => {
    if (seasons.length && !seasons.includes(activeSeason)) {
      setActiveSeason(nextEpisode?.season ?? seasons[0]);
    }
  }, [seasons, activeSeason, nextEpisode]);

  useEffect(() => {
    setActiveSeason(nextEpisode?.season ?? seasons[0] ?? 1);
    // Reset selected season only when switching to a different series.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!episodes.length) {
    return (
      <div className="page">
        <ErrorBanner message={error} onDismiss={onDismissError} />
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <Icon name="chevronRight" size={14} />
          <span aria-current="page">{series}</span>
        </nav>
        <h1 className="page-title">{series}</h1>
        <div className="empty-state">
          <h2>Series not found</h2>
          <p>No episodes are currently available for this show.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  const title = episodes[0].series_name?.trim() || series;
  const parentFolder = episodes[0]?.folder || '';
  const posterMovie = episodes.find((e) => posterSrc(e)) ?? episodes[0];
  const poster = posterSrc(posterMovie);
  const overview = episodes.find((e) => e.series_overview?.trim())?.series_overview ?? null;
  const regularSeasons = seasons.filter((s) => s !== EXTRA_SEASON);
  const extraCount = episodes.filter(isExtraEpisode).length;
  const regularEpCount = episodes.length - extraCount;
  const metaParts: string[] = [];
  if (regularSeasons.length > 0) {
    metaParts.push(`${regularSeasons.length} season${regularSeasons.length === 1 ? '' : 's'}`);
    metaParts.push(`${regularEpCount} episode${regularEpCount === 1 ? '' : 's'}`);
  }
  if (extraCount > 0) {
    metaParts.push(`${extraCount} extra${extraCount === 1 ? '' : 's'}`);
  }
  const seasonEpisodes = episodes.filter((e) => (e.season ?? 1) === activeSeason);
  const nextProgress = nextEpisode ? progress[nextEpisode.drive_file_id] : undefined;
  const seriesLiked = isGroupFavorited(episodes, favorites);
  const nextLabel = nextEpisode
    ? isExtraEpisode(nextEpisode) && nextEpisode.episode == null
      ? nextEpisode.title
      : formatEpisodeCode(nextEpisode.season, nextEpisode.episode) || nextEpisode.title
    : '';
  const ctaLabel = nextEpisode
    ? `${nextProgress && !nextProgress.completed ? 'Continue' : 'Play'} ${nextLabel}`
    : 'Play';

  return (
    <div className="page">
      <ErrorBanner message={error} onDismiss={onDismissError} />

      <nav className="breadcrumb" aria-label="Breadcrumb">
        {parentFolder ? (
          <Link to={routePath({ name: 'folder', folder: parentFolder })}>{parentFolder}</Link>
        ) : (
          <Link to="/">Home</Link>
        )}
        <Icon name="chevronRight" size={14} />
        <span aria-current="page">{title}</span>
      </nav>

      <div className="series-head">
        <div className="series-poster">
          {poster ? (
            <img alt="" referrerPolicy="no-referrer" src={poster} />
          ) : (
            <div className="poster-placeholder" aria-hidden="true">
              <span className="poster-ph-title">{title}</span>
            </div>
          )}
        </div>
        <div className="series-info">
          <h1 className="page-title">{title}</h1>
          <div className="collection-meta">{metaParts.join(' · ')}</div>
          {overview && <p className="series-overview">{overview}</p>}
          <div className="series-actions">
            {nextEpisode && (
              <Link
                className="btn btn-pri"
                to={routePath({ name: 'watch', id: nextEpisode.drive_file_id })}
              >
                {ctaLabel}
              </Link>
            )}
            <button
              className={seriesLiked ? 'btn btn-pri' : 'btn'}
              type="button"
              aria-pressed={seriesLiked}
              onClick={() => onFavoriteGroup(episodes, title)}
            >
              {seriesLiked ? 'In My List' : 'My List'}
            </button>
          </div>
        </div>
      </div>

      {seasons.length > 1 && (
        <div className="season-bar">
          <div className="seg-inline" role="tablist" aria-label="Seasons">
            {seasons.map((s) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={activeSeason === s}
                className={activeSeason === s ? 'active' : ''}
                onClick={() => setActiveSeason(s)}
              >
                {formatSeasonLabel(s)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="episode-list">
        {seasonEpisodes.map((ep, idx) => {
          const p = progress[ep.drive_file_id];
          const pct =
            p && p.duration_seconds > 0
              ? Math.min(100, Math.round((p.position_seconds / p.duration_seconds) * 100))
              : 0;
          const liked = favorites.has(ep.drive_file_id);
          const epCode =
            ep.episode != null
              ? `E${String(ep.episode).padStart(2, '0')}`
              : isExtraEpisode(ep)
                ? String(idx + 1).padStart(2, '0')
                : formatEpisodeCode(ep.season, ep.episode);
          const dur = formatDuration(ep.duration_seconds);
          const status = p?.completed ? 'Watched' : p ? `${pct}%` : '';
          const meta = [dur, status].filter(Boolean).join(' · ');

          return (
            <div key={ep.drive_file_id} className="ep-row">
              <Link
                className="ep-link"
                to={routePath({ name: 'watch', id: ep.drive_file_id })}
              >
                <span className="ep-num">{epCode || '—'}</span>
                <div className="ep-body">
                  <div className="ep-title">{ep.title}</div>
                  {meta && <div className="ep-meta">{meta}</div>}
                  {p && (
                    <div className="ep-progress">
                      <span style={{ width: `${p.completed ? 100 : pct}%` }} />
                    </div>
                  )}
                </div>
              </Link>
              {p && (
                <button
                  className="ico-btn"
                  type="button"
                  title="Remove from watch history"
                  aria-label={`Remove ${ep.title} from watch history`}
                  onClick={() => onClearProgress(ep.drive_file_id)}
                >
                  <Icon name="x" size={14} />
                </button>
              )}
              <button
                className={liked ? 'ico-btn ep-fav liked' : 'ico-btn ep-fav'}
                type="button"
                aria-pressed={liked}
                aria-label={liked ? `Remove ${ep.title} from My List` : `Add ${ep.title} to My List`}
                onClick={() => onFavorite(ep)}
              >
                <Icon name={liked ? 'heartFill' : 'heart'} size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
