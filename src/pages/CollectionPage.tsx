import type { Movie, Progress } from '../api.ts';
import {
  formatYearRange,
  isEpisode,
  isGroupFavorited,
  sortMoviesChronologically,
} from '../catalog.ts';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { Icon } from '../components/Icons.tsx';
import { MovieGrid } from '../components/MovieCard.tsx';
import { Link, routePath } from '../router.tsx';

interface CollectionPageProps {
  collection: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onDismissError: () => void;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
}

export default function CollectionPage({
  collection,
  movies,
  progress,
  favorites,
  error,
  onDismissError,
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
  const parentFolder = list[0]?.folder || '';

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
