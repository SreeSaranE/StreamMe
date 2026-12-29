import { posterSrc, type Movie, type Progress } from '../../api.ts';
import { formatEpisodeCode, isEpisode } from '../../catalog.ts';
import { formatDuration } from '../../playback.ts';
import { Link, routePath } from '../../router.tsx';

interface PlayerDetailsProps {
  movie: Movie;
  duration: number;
  episodeCode: string;
  collectionCount: number;
  saved?: Progress;
  isFavorite: boolean;
  error: string;
  saveError: string;
  upNext: Movie[];
  onFavorite: (movie: Movie) => void;
  onMarkWatched: () => void;
  onSelectNext: (movie: Movie) => void;
}

export function PlayerDetails({
  movie,
  duration,
  episodeCode,
  collectionCount,
  saved,
  isFavorite,
  error,
  saveError,
  upNext,
  onFavorite,
  onMarkWatched,
  onSelectNext,
}: PlayerDetailsProps) {
  const metaLine = isEpisode(movie)
    ? [episodeCode, formatDuration(duration)].filter(Boolean).join(' · ')
    : [movie.year, formatDuration(duration)].filter(Boolean).join(' · ');

  return (
    <section className="player-below">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      {saveError && (
        <div className="banner-error" role="alert">
          {saveError}
        </div>
      )}

      <div className="below-head">
        <div className="below-info">
          {isEpisode(movie) && movie.series_name && (
            <Link
              className="below-parent"
              to={routePath({ name: 'series', series: movie.series_name })}
            >
              {movie.series_name}
            </Link>
          )}
          {!isEpisode(movie) && movie.collection_name && collectionCount >= 2 && (
            <Link
              className="below-parent"
              to={routePath({ name: 'collection', collection: movie.collection_name })}
            >
              {movie.collection_name}
            </Link>
          )}
          <h1>{movie.title}</h1>
          {metaLine && <div className="below-meta">{metaLine}</div>}
          {(movie.overview || movie.series_overview) && (
            <p className="below-desc">{movie.overview || movie.series_overview}</p>
          )}
        </div>
        <div className="below-actions">
          <button
            className={isFavorite ? 'btn btn-pri' : 'btn'}
            type="button"
            aria-pressed={isFavorite}
            onClick={() => onFavorite(movie)}
          >
            {isFavorite ? 'In My List' : 'My List'}
          </button>
          <button className="btn" type="button" onClick={onMarkWatched}>
            {saved?.completed ? 'Reset' : 'Mark watched'}
          </button>
        </div>
      </div>

      {upNext.length > 0 && (
        <div className="upnext">
          <div className="upnext-label">Up Next</div>
          <div className="upnext-grid">
            {upNext.map((next) => {
              const thumb = posterSrc(next);
              return (
                <button
                  key={next.drive_file_id}
                  className="un-item"
                  type="button"
                  onClick={() => onSelectNext(next)}
                >
                  <div className="un-thumb">
                    {thumb ? (
                      <img alt="" loading="lazy" referrerPolicy="no-referrer" src={thumb} />
                    ) : (
                      <span>{next.title.slice(0, 2).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="un-meta">
                    <strong>{next.title}</strong>
                    <span>
                      {isEpisode(next)
                        ? [next.series_name, formatEpisodeCode(next.season, next.episode)].filter(Boolean).join(' · ')
                        : next.year ?? ''}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
