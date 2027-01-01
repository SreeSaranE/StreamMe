import { useMemo } from 'react';
import type { Movie, Progress } from '../api.ts';
import { filterAndSortBrowseItems, getMyListItems } from '../catalog.ts';
import { BrowseControls, usePersistedBrowseState } from '../components/BrowseControls.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { BrowseGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

interface MyListPageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onDismissError: () => void;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
}

export default function MyListPage({
  movies,
  progress,
  favorites,
  error,
  onDismissError,
  onFavorite,
  onFavoriteGroup,
}: MyListPageProps) {
  const { sort, filter, setSort, setFilter } = usePersistedBrowseState('mylist');
  const allItems = useMemo(() => getMyListItems(movies, favorites), [movies, favorites]);
  const items = useMemo(
    () => filterAndSortBrowseItems(allItems, { sort, filter, progress }),
    [allItems, sort, filter, progress],
  );

  return (
    <div className="page">
      <ErrorBanner message={error} onDismiss={onDismissError} />
      <div className="page-head">
        <h1 className="page-title">My List</h1>
        {allItems.length > 0 && (
          <BrowseControls
            sort={sort}
            filter={filter}
            onSortChange={setSort}
            onFilterChange={setFilter}
          />
        )}
      </div>
      {items.length ? (
        <BrowseGrid
          items={items}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
          onFavoriteGroup={onFavoriteGroup}
        />
      ) : allItems.length > 0 ? (
        <div className="empty-state">
          <h2>All watched</h2>
          <p>No unwatched videos remain in My List.</p>
          <button className="btn" type="button" onClick={() => setFilter('all')}>
            Show all
          </button>
        </div>
      ) : (
        <div className="empty-state">
          <h2>Your list is empty</h2>
          <p>Save movies, series, or collections with the heart button to find them here.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
