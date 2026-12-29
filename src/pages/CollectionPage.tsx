import type { Movie, Progress } from '../api.ts';
import {
  formatYearRange,
  isEpisode,
  isGroupFavorited,
  sortMoviesChronologically,
} from '../catalog.ts';
import { Icon } from '../components/Icons.tsx';
import { MovieGrid } from '../components/MovieCard.tsx';
import { goBack, Link, routePath } from '../router.tsx';

interface CollectionPageProps {
  collection: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
}

export default function CollectionPage({
  collection,
  movies,
  progress,
  favorites,
  error,
  onFavorite,
  onFavoriteGroup,
}: CollectionPageProps) {
  const key = collection.trim().toLowerCase();
  const list = sortMoviesChronologically(
    movies.filter((m) => !isEpisode(m) && m.collection_name?.trim().toLowerCase() === key),
  );
  const title = list[0]?.collection_name?.trim() || collection;
  const span = formatYearRange(list);
  const meta = list.length
    ? [span, `${list.length} movie${list.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
    : '';
  const collectionLiked = isGroupFavorited(list, favorites);
  const fallbackPath = list[0]?.folder
    ? routePath({ name: 'folder', folder: list[0].folder })
    : '/';

  return (
    <div className="page">
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      <button className="back-btn" type="button" onClick={() => goBack(fallbackPath)}>
        <Icon name="back" size={16} />
        <span>Back</span>
      </button>
      <div className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          {meta && <p className="collection-meta">{meta}</p>}
        </div>
        {list.length > 0 && (
          <button
            className={collectionLiked ? 'btn btn-pri' : 'btn'}
            type="button"
            aria-pressed={collectionLiked}
            onClick={() => onFavoriteGroup(list, title)}
          >
            {collectionLiked ? 'In My List' : 'My List'}
          </button>
        )}
      </div>
      {list.length ? (
        <MovieGrid
          list={list}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
        />
      ) : (
        <div className="empty-state">
          <h2>Collection not found</h2>
          <p>No movies are currently in this collection.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
