import { useMemo, useState } from 'react';
import type { Movie, Progress } from '../api.ts';
import {
  filterAndSortBrowseItems,
  getContinueWatching,
  getMyListItems,
  getRecentlyAdded,
  groupBrowseItems,
  type BrowseFilter,
  type BrowseSort,
} from '../catalog.ts';
import { BrowseControls } from '../components/BrowseControls.tsx';
import { BrowseRow, MovieRow } from '../components/MovieCard.tsx';

interface HomePageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  syncing: boolean;
  error: string;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
  onSync: () => void;
}

export default function HomePage({
  movies,
  progress,
  favorites,
  syncing,
  error,
  onFavorite,
  onFavoriteGroup,
  onSync,
}: HomePageProps) {
  const [sort, setSort] = useState<BrowseSort>('title');
  const [filter, setFilter] = useState<BrowseFilter>('all');

  const errorBanner = error ? (
    <div className="banner-error" role="alert">
      {error}
    </div>
  ) : null;

  const continuing = useMemo(() => getContinueWatching(movies, progress), [movies, progress]);
  const myListItems = useMemo(() => getMyListItems(movies, favorites), [movies, favorites]);
  const recentlyAdded = useMemo(() => {
    const recent = getRecentlyAdded(movies);
    return filter === 'unwatched'
      ? filterAndSortBrowseItems(recent, { sort: 'recent', filter: 'unwatched', progress })
      : recent;
  }, [movies, filter, progress]);

  const folders = useMemo(
    () => [...new Set(movies.map((m) => m.folder).filter(Boolean))].sort(),
    [movies],
  );
  const folderRows = useMemo(
    () =>
      folders.map((folder) => ({
        folder,
        items: filterAndSortBrowseItems(
          groupBrowseItems(movies.filter((m) => m.folder === folder)),
          { sort, filter, progress },
        ),
      })),
    [folders, movies, sort, filter, progress],
  );
  const rootItems = useMemo(
    () =>
      filterAndSortBrowseItems(
        groupBrowseItems(movies.filter((m) => !m.folder)),
        { sort, filter, progress },
      ),
    [movies, sort, filter, progress],
  );

  if (!movies.length && !syncing) {
    return (
      <div className="page">
        {errorBanner}
        <div className="empty-state">
          <h2>No videos yet</h2>
          <p>Add files to your Drive media folder.</p>
          <button className="btn btn-pri" type="button" onClick={onSync}>
            Sync library
          </button>
        </div>
      </div>
    );
  }

  const hasVisibleRows =
    continuing.length > 0 ||
    recentlyAdded.length > 0 ||
    myListItems.length > 0 ||
    folderRows.some((r) => r.items.length > 0) ||
    rootItems.length > 0;

  return (
    <div className="page">
      {errorBanner}
      <div className="browse-bar">
        <BrowseControls
          sort={sort}
          filter={filter}
          onSortChange={setSort}
          onFilterChange={setFilter}
        />
      </div>
      {hasVisibleRows ? (
        <>
          <MovieRow
            title="Continue Watching"
            list={continuing}
            progress={progress}
            favorites={favorites}
            onFavorite={onFavorite}
          />
          <BrowseRow
            title="Recently Added"
            items={recentlyAdded}
            progress={progress}
            favorites={favorites}
            onFavorite={onFavorite}
            onFavoriteGroup={onFavoriteGroup}
          />
          <BrowseRow
            title="My List"
            items={myListItems}
            progress={progress}
            favorites={favorites}
            onFavorite={onFavorite}
            onFavoriteGroup={onFavoriteGroup}
          />
          {folderRows.map(({ folder, items }) => (
            <BrowseRow
              key={folder}
              title={folder}
              items={items}
              progress={progress}
              favorites={favorites}
              onFavorite={onFavorite}
              onFavoriteGroup={onFavoriteGroup}
            />
          ))}
          <BrowseRow
            title="Library"
            items={rootItems}
            progress={progress}
            favorites={favorites}
            onFavorite={onFavorite}
            onFavoriteGroup={onFavoriteGroup}
          />
        </>
      ) : (
        <div className="empty-state">
          <h2>All watched</h2>
          <p>No unwatched videos match the current filter.</p>
          <button className="btn" type="button" onClick={() => setFilter('all')}>
            Show all
          </button>
        </div>
      )}
    </div>
  );
}
