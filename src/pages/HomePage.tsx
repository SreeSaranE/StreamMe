import { useMemo, useState } from 'react';
import type { Movie, Progress } from '../api.ts';
import {
  filterAndSortBrowseItems,
  getContinueWatching,
  getMyListItems,
  getRecentlyAdded,
  groupBrowseItems,
} from '../catalog.ts';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { BrowseRow, MovieRow } from '../components/MovieCard.tsx';
import { Link, routePath } from '../router.tsx';

interface HomePageProps {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  syncing: boolean;
  error: string;
  onDismissError: () => void;
  onFavorite: (movie: Movie) => void;
  onFavoriteGroup: (movies: Movie[], label: string) => void;
  onClearProgress: (driveFileId: string) => void;
  onSync: () => void;
}

export default function HomePage({
  movies,
  progress,
  favorites,
  syncing,
  error,
  onDismissError,
  onFavorite,
  onFavoriteGroup,
  onClearProgress,
  onSync,
}: HomePageProps) {
  const [hideWatched, setHideWatched] = useState(true);
  const filter = hideWatched ? 'unwatched' : 'all';

  const errorBanner = <ErrorBanner message={error} onDismiss={onDismissError} />;

  const continuing = useMemo(() => getContinueWatching(movies, progress), [movies, progress]);
  const myListItems = useMemo(
    () =>
      filterAndSortBrowseItems(getMyListItems(movies, favorites), {
        sort: 'title',
        filter,
        progress,
      }),
    [movies, favorites, progress, filter],
  );
  const recentlyAdded = useMemo(
    () => getRecentlyAdded(movies, 16, { filter, progress }),
    [movies, progress, filter],
  );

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
          { sort: 'title', filter, progress },
        ),
      })),
    [folders, movies, progress, filter],
  );
  const rootItems = useMemo(
    () =>
      filterAndSortBrowseItems(
        groupBrowseItems(movies.filter((m) => !m.folder)),
        { sort: 'title', filter, progress },
      ),
    [movies, progress, filter],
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
      {movies.length > 0 && (
        <div className="home-bar">
          <button
            type="button"
            className={hideWatched ? 'btn btn-pri filter-chip' : 'btn filter-chip'}
            aria-pressed={hideWatched}
            onClick={() => setHideWatched((prev) => !prev)}
          >
            Hide watched
          </button>
        </div>
      )}
      {hasVisibleRows ? (
        <>
          <MovieRow
            title="Continue Watching"
            to="/history"
            list={continuing}
            progress={progress}
            favorites={favorites}
            onFavorite={onFavorite}
            onClearProgress={onClearProgress}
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
            to="/mylist"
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
              to={routePath({ name: 'folder', folder })}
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
          <h2>All caught up</h2>
          <p>You have watched everything in your library.</p>
          <div className="empty-actions">
            <button
              className="btn btn-pri"
              type="button"
              onClick={() => setHideWatched(false)}
            >
              Show watched
            </button>
            <Link to="/history" className="btn">
              View History
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
