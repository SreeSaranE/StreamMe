import { useMemo, useState } from 'react';
import type { Movie, Progress } from '../api.ts';
import {
  filterAndSortBrowseItems,
  groupBrowseItems,
  type BrowseSort,
} from '../catalog.ts';
import { usePersistedBrowseState } from '../components/BrowseControls.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { BrowseGrid } from '../components/MovieCard.tsx';
import { Link } from '../router.tsx';

type SearchTypeFilter = 'all' | 'movie' | 'series';

const TYPE_OPTIONS: Array<{ value: SearchTypeFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'series', label: 'Series' },
];

const SORT_OPTIONS: Array<{ value: BrowseSort; label: string }> = [
  { value: 'title', label: 'A–Z' },
  { value: 'recent', label: 'Recently Added' },
  { value: 'year', label: 'Year' },
];

interface SearchPageProps {
  query: string;
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  error: string;
  onDismissError: () => void;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
}

export default function SearchPage({
  query,
  movies,
  progress,
  favorites,
  error,
  onDismissError,
  onFavorite,
  onFavoriteGroup,
}: SearchPageProps) {
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter>('all');
  const { sort, filter, setSort, setFilter } = usePersistedBrowseState('search');
  const unwatchedOnly = filter === 'unwatched';

  const trimmed = query.trim();
  const allItems = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    const list = movies.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.folder.toLowerCase().includes(q) ||
        (m.collection_name?.toLowerCase().includes(q) ?? false) ||
        (m.series_name?.toLowerCase().includes(q) ?? false) ||
        (m.episode_title?.toLowerCase().includes(q) ?? false) ||
        (m.year != null && String(m.year).includes(q)),
    );
    return groupBrowseItems(list);
  }, [movies, trimmed]);

  const items = useMemo(() => {
    const typed = allItems.filter((item) => {
      if (typeFilter === 'movie') return item.kind === 'movie' || item.kind === 'collection';
      if (typeFilter === 'series') return item.kind === 'series';
      return true;
    });
    return filterAndSortBrowseItems(typed, { sort, filter, progress });
  }, [allItems, typeFilter, sort, filter, progress]);

  const heading = trimmed
    ? `${items.length} result${items.length === 1 ? '' : 's'} for “${trimmed}”`
    : 'Search';

  return (
    <div className="page">
      <ErrorBanner message={error} onDismiss={onDismissError} />
      <div className="page-head">
        <h1 className="page-title">{heading}</h1>
        {trimmed && allItems.length > 0 && (
          <div className="browse-controls">
            <div className="seg-inline" role="group" aria-label="Filter by type">
              {TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={typeFilter === opt.value ? 'active' : ''}
                  aria-pressed={typeFilter === opt.value}
                  onClick={() => setTypeFilter(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="seg-inline" role="group" aria-label="Sort results">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={sort === opt.value ? 'active' : ''}
                  aria-pressed={sort === opt.value}
                  onClick={() => setSort(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={unwatchedOnly ? 'btn btn-pri filter-chip' : 'btn filter-chip'}
              aria-pressed={unwatchedOnly}
              onClick={() => setFilter(unwatchedOnly ? 'all' : 'unwatched')}
            >
              Unwatched
            </button>
          </div>
        )}
      </div>
      {!trimmed ? (
        <div className="empty-state">
          <h2>Search your library</h2>
          <p>Type a movie title, series, collection, folder, or year above.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      ) : items.length ? (
        <BrowseGrid
          items={items}
          progress={progress}
          favorites={favorites}
          onFavorite={onFavorite}
          onFavoriteGroup={onFavoriteGroup}
        />
      ) : allItems.length > 0 ? (
        <div className="empty-state">
          <h2>No matching items</h2>
          <p>Try resetting your type or watched filters.</p>
          <button
            className="btn"
            type="button"
            onClick={() => {
              setTypeFilter('all');
              setFilter('all');
            }}
          >
            Show all
          </button>
        </div>
      ) : (
        <div className="empty-state">
          <h2>No matches</h2>
          <p>Try another title or year.</p>
          <Link to="/" className="btn">
            Back to Home
          </Link>
        </div>
      )}
    </div>
  );
}
