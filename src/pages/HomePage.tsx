import { useMemo } from 'react';
import type { Movie, Progress } from '../api.ts';
import {
  filterAndSortBrowseItems,
  getContinueWatching,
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
  const errorBanner = <ErrorBanner message={error} onDismiss={onDismissError} />;

  const continuing = useMemo(() => getContinueWatching(movies, progress), [movies, progress]);
  const recentlyAdded = useMemo(
    () => getRecentlyAdded(movies, 16, { filter: 'unwatched', progress }),
    [movies, progress],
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
          { sort: 'title', filter: 'unwatched', progress },
        ),
      })),
    [folders, movies, progress],
  );
  const rootItems = useMemo(
    () =>
      filterAndSortBrowseItems(
        groupBrowseItems(movies.filter((m) => !m.folder)),
        { sort: 'title', filter: 'unwatched', progress },
      ),
    [movies, progress],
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
    folderRows.some((r) => r.items.length > 0) ||
    rootItems.length > 0;

  return (
    <div className="page">
      {errorBanner}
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
          <Link to="/history" className="btn btn-pri">
            View History
          </Link>
        </div>
      )}
    </div>
  );
}
