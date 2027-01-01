import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ApiError,
  fetchLibraryData,
  getDriveToken,
  runStartup,
  setAuthToken,
  signOut,
  startStreaming,
  supabase,
  syncLibrary,
  type Movie,
  type Progress,
} from './api.ts';
import Layout from './components/Layout.tsx';
import { Link } from './router.tsx';
import CollectionPage from './pages/CollectionPage.tsx';
import FolderPage from './pages/FolderPage.tsx';
import HistoryPage from './pages/HistoryPage.tsx';
import HistorySeriesPage from './pages/HistorySeriesPage.tsx';
import HomePage from './pages/HomePage.tsx';
import MyListPage from './pages/MyListPage.tsx';
import NotFoundPage from './pages/NotFoundPage.tsx';
import SearchPage from './pages/SearchPage.tsx';
import SeriesPage from './pages/SeriesPage.tsx';
import {
  applyPreferencesToDom,
  loadPreferences,
  savePreferences,
  type Preferences,
} from './preferences.ts';
import { useRoute } from './router.tsx';

const loadWatchPage = () => import('./pages/WatchPage.tsx');
let watchPagePrefetched = false;
const WatchPage = lazy(loadWatchPage);
const SettingsPage = lazy(() => import('./pages/SettingsPage.tsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.tsx'));

interface RouteErrorBoundaryProps {
  resetKey: string;
  fullScreen?: boolean;
  children: ReactNode;
}

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const content = (
      <>
        <h2 className="sentence">Failed to load page</h2>
        <p>The app may have been updated or your connection dropped. Reload to continue.</p>
        <div className="auth-actions">
          <button className="btn btn-pri" type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
          <button className="btn" type="button" onClick={() => this.setState({ hasError: false })}>
            Retry
          </button>
        </div>
      </>
    );
    if (this.props.fullScreen) {
      return (
        <main className="auth-screen">
          <div className="auth-card">
            <div className="auth-mark" aria-hidden="true">S</div>
            {content}
          </div>
        </main>
      );
    }
    return (
      <div className="page">
        <div className="empty-state">{content}</div>
      </div>
    );
  }
}

const SKELETON_ITEMS = Array.from({ length: 10 }, (_, i) => i);

function SkeletonPage() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading">
      <div className="skel-title" />
      <div className="grid">
        {SKELETON_ITEMS.map((i) => (
          <div key={i} className="skel-card">
            <div className="skel-media" />
            <div className="skel-line" />
            <div className="skel-line short" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null>();
  const [prefs, setPrefs] = useState<Preferences>(() => loadPreferences());

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      setAuthToken(s?.access_token ?? null);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    applyPreferencesToDom(prefs);
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    if (prefs.themeMode !== 'system' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyPreferencesToDom(prefs);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<Preferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  if (session === undefined) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div className="spinner" aria-label="Loading" />
          <p>Loading…</p>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div className="auth-mark" aria-hidden="true">S</div>
          <h1>StreamMe</h1>
          <p>Personal Google Drive media library</p>
          <button
            className="btn btn-pri auth-btn"
            type="button"
            onClick={() =>
              supabase.auth.signInWithOAuth({
                provider: 'google',
                options: { redirectTo: location.origin },
              })
            }
          >
            Continue with Google
          </button>
        </div>
      </main>
    );
  }

  return <Library key={session.user.id} session={session} prefs={prefs} onUpdatePrefs={updatePrefs} />;
}

interface LibraryProps {
  session: Session;
  prefs: Preferences;
  onUpdatePrefs: (patch: Partial<Preferences>) => void;
}

function Library({ session, prefs, onUpdatePrefs }: LibraryProps) {
  const route = useRoute();
  const [movies, setMovies] = useState<Movie[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | undefined>(undefined);
  const syncingRef = useRef(false);
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const syncIntervalRef = useRef(prefs.syncIntervalMinutes);
  syncIntervalRef.current = prefs.syncIntervalMinutes;

  const userEmail = session.user.email ?? '';

  const notify = useCallback((message: string) => {
    setToastMsg(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3400);
  }, []);

  const clearError = useCallback(() => setError(''), []);

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  useEffect(() => {
    if (!ready || route.name === 'watch' || watchPagePrefetched) return;
    const prefetch = () => {
      watchPagePrefetched = true;
      loadWatchPage().catch(() => {
        watchPagePrefetched = false;
      });
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 2000 });
      return () => win.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(prefetch, 200);
    return () => window.clearTimeout(id);
  }, [ready, route.name]);

  // Update document title to match the active route.
  useEffect(() => {
    switch (route.name) {
      case 'home':
        document.title = 'StreamMe';
        break;
      case 'mylist':
        document.title = 'My List — StreamMe';
        break;
      case 'history':
        document.title = 'History — StreamMe';
        break;
      case 'history-series':
        document.title = `${route.series} History — StreamMe`;
        break;
      case 'folder':
        document.title = `${route.folder} — StreamMe`;
        break;
      case 'collection':
        document.title = `${route.collection} — StreamMe`;
        break;
      case 'series':
        document.title = `${route.series} — StreamMe`;
        break;
      case 'search':
        document.title = 'Search — StreamMe';
        break;
      case 'settings':
        document.title = 'Settings — StreamMe';
        break;
      case 'admin':
        document.title = 'Administration — StreamMe';
        break;
      case 'watch': {
        const movie = movies.find((m) => m.drive_file_id === route.id);
        document.title = movie
          ? movie.kind === 'episode' && movie.series_name
            ? `${movie.series_name} — ${movie.title} — StreamMe`
            : `${movie.title} — StreamMe`
          : 'StreamMe';
        break;
      }
      case 'not-found':
        document.title = 'Not Found — StreamMe';
        break;
    }
  }, [route, movies]);

  const fetchLibrary = useCallback(() => fetchLibraryData(supabase), []);

  const load = useCallback(async () => {
    const data = await fetchLibrary();
    setMovies(data.movies);
    setProgress(data.progress);
    setFavorites(data.favorites);
    return data.movies;
  }, [fetchLibrary]);

  const sync = useCallback(
    async (showToast = true, refreshMetadata = false) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      setError('');
      try {
        await syncLibrary({ refreshMetadata });
        await load();
        if (showToast) notify(refreshMetadata ? 'Metadata refreshed' : 'Library synced');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [load, notify],
  );

  useEffect(() => {
    let cancelled = false;
    setError('');
    setDenied(false);
    (async () => {
      try {
        let admin = false;
        const { movies: current, progress: loadedProgress, favorites: loadedFavorites } =
          await runStartup({
            getDriveToken: async () => {
              const tok = await getDriveToken();
              admin = Boolean(tok.isAdmin);
              return tok;
            },
            startStreaming,
            fetchLibrary,
          });
        if (cancelled) return;
        setIsAdmin(admin);
        setMovies(current);
        setProgress(loadedProgress);
        setFavorites(loadedFavorites);
        setReady(true);
        const intervalMin = syncIntervalRef.current;
        if (intervalMin > 0) {
          const newest = Math.max(0, ...current.map((m) => Date.parse(m.synced_at) || 0));
          if (Date.now() - newest > intervalMin * 60_000) await sync(false);
        }
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setDenied(true);
        else setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchLibrary, sync, retryCount]);

  const toggleFavorite = useCallback(
    async (movie: Movie) => {
      const id = movie.drive_file_id;
      let added = false;
      setFavorites((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
          added = false;
        } else {
          next.add(id);
          added = true;
        }
        return next;
      });
      const { error: err } = added
        ? await supabase.from('favorites').insert({ drive_file_id: id })
        : await supabase.from('favorites').delete().eq('drive_file_id', id);
      if (err) {
        setFavorites((prev) => {
          const reverted = new Set(prev);
          if (added) reverted.delete(id);
          else reverted.add(id);
          return reverted;
        });
        setError(err.message);
      } else {
        notify(added ? 'Saved to My List' : 'Removed from My List');
      }
    },
    [notify],
  );

  const toggleFavoriteGroup = useCallback(
    async (groupMovies: Movie[], label: string) => {
      if (!groupMovies.length) return;
      const ids = [...new Set(groupMovies.map((m) => m.drive_file_id))];
      const prevSnapshot = new Set(favoritesRef.current);
      const allLiked = ids.every((id) => prevSnapshot.has(id));
      const adding = !allLiked;

      setFavorites((prev) => {
        const next = new Set(prev);
        for (const id of ids) {
          if (adding) next.add(id);
          else next.delete(id);
        }
        return next;
      });

      let failed: Error | null = null;
      if (adding) {
        for (let i = 0; i < ids.length; i += 500) {
          const batch = ids.slice(i, i + 500).map((drive_file_id) => ({ drive_file_id }));
          const { error: err } = await supabase
            .from('favorites')
            .upsert(batch, { onConflict: 'user_id,drive_file_id', ignoreDuplicates: true });
          if (err) {
            failed = new Error(err.message);
            break;
          }
        }
      } else {
        for (let i = 0; i < ids.length; i += 200) {
          const batch = ids.slice(i, i + 200);
          const { error: err } = await supabase.from('favorites').delete().in('drive_file_id', batch);
          if (err) {
            failed = new Error(err.message);
            break;
          }
        }
      }

      if (failed) {
        setFavorites(prevSnapshot);
        setError(failed.message);
      } else {
        notify(adding ? `Saved ${label} to My List` : `Removed ${label} from My List`);
      }
    },
    [notify],
  );

  const clearProgress = useCallback(
    async (driveFileId: string) => {
      const { error: err } = await supabase
        .from('watch_progress')
        .delete()
        .eq('drive_file_id', driveFileId);
      if (err) {
        setError(err.message);
        return;
      }
      setProgress((prev) => {
        const next = { ...prev };
        delete next[driveFileId];
        return next;
      });
      notify('Removed from watch history');
    },
    [notify],
  );

  const clearProgressMany = useCallback(
    async (driveFileIds: string[], label?: string) => {
      const ids = [...new Set(driveFileIds)];
      if (!ids.length) return;
      const deletedIds: string[] = [];
      let failedMsg = '';
      for (let i = 0; i < ids.length; i += 200) {
        const batch = ids.slice(i, i + 200);
        const { error: err } = await supabase
          .from('watch_progress')
          .delete()
          .in('drive_file_id', batch);
        if (err) {
          failedMsg = err.message;
          break;
        }
        deletedIds.push(...batch);
      }
      if (deletedIds.length > 0) {
        setProgress((prev) => {
          const next = { ...prev };
          for (const id of deletedIds) delete next[id];
          return next;
        });
      }
      if (failedMsg) {
        setError(failedMsg);
        return;
      }
      notify(label ? `Cleared ${label} from watch history` : 'Removed from watch history');
    },
    [notify],
  );

  const folders = useMemo(() => {
    const names = new Set<string>();
    for (const m of movies) {
      if (m.folder) names.add(m.folder);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [movies]);

  const activeFolder = useMemo(() => {
    if (route.name === 'folder') return route.folder;
    if (route.name === 'collection') {
      const key = route.collection.trim().toLowerCase();
      return (
        movies.find((m) => m.kind !== 'episode' && m.collection_name?.trim().toLowerCase() === key)
          ?.folder || null
      );
    }
    if (route.name === 'series') {
      const key = route.series.trim().toLowerCase();
      return (
        movies.find((m) => m.kind === 'episode' && m.series_name?.trim().toLowerCase() === key)
          ?.folder || null
      );
    }
    return null;
  }, [route, movies]);

  if (denied) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div className="auth-mark" aria-hidden="true">S</div>
          <h1 className="sentence">Not authorized</h1>
          <p>This Google account does not have access.</p>
          <button className="btn auth-btn" type="button" onClick={signOut}>
            Switch account
          </button>
        </div>
      </main>
    );
  }

  if (!ready) {
    if (error) {
      return (
        <main className="auth-screen">
          <div className="auth-card">
            <div className="auth-mark" aria-hidden="true">S</div>
            <p className="auth-error">{error}</p>
            <div className="auth-actions">
              <button className="btn btn-pri" type="button" onClick={() => setRetryCount((n) => n + 1)}>
                Retry
              </button>
              <button className="btn" type="button" onClick={signOut}>
                Sign out
              </button>
            </div>
          </div>
        </main>
      );
    }
    if (route.name === 'watch') {
      return (
        <main className="auth-screen">
          <div className="auth-card">
            <div className="spinner" aria-label="Loading" />
            <p>Loading…</p>
          </div>
        </main>
      );
    }
    return (
      <Layout
        route={route}
        folders={[]}
        activeFolder={null}
        syncing={true}
        collapsed={prefs.sidebarCollapsed}
        userEmail={userEmail}
        isAdmin={false}
        onSync={() => {}}
        onToggleCollapse={() => onUpdatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })}
      >
        <SkeletonPage />
      </Layout>
    );
  }

  const toast = toastMsg ? (
    <div className="toast-wrap" aria-live="polite">
      <div className="toast" role="status">{toastMsg}</div>
    </div>
  ) : null;

  // Full-viewport distraction-free player (outside sidebar shell).
  if (route.name === 'watch') {
    return (
      <>
        <RouteErrorBoundary resetKey={`watch:${route.id}`} fullScreen>
          <Suspense
            fallback={
              <main className="auth-screen">
                <div className="auth-card">
                  <div className="spinner" aria-label="Loading" />
                  <p>Loading…</p>
                </div>
              </main>
            }
          >
            <WatchPage
              id={route.id}
              movies={movies}
              progress={progress}
              favorites={favorites}
              prefs={prefs}
              onUpdatePrefs={onUpdatePrefs}
              onNotify={notify}
              onProgress={(p) => setProgress((all) => ({ ...all, [p.drive_file_id]: p }))}
              onClearProgress={clearProgress}
              onFavorite={toggleFavorite}
            />
          </Suspense>
        </RouteErrorBoundary>
        {toast}
      </>
    );
  }

  let page;
  switch (route.name) {
    case 'home':
      page = (
        <HomePage
          movies={movies}
          progress={progress}
          favorites={favorites}
          syncing={syncing}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onFavoriteGroup={toggleFavoriteGroup}
          onClearProgress={clearProgress}
          onSync={() => sync(true)}
        />
      );
      break;
    case 'mylist':
      page = (
        <MyListPage
          movies={movies}
          progress={progress}
          favorites={favorites}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onFavoriteGroup={toggleFavoriteGroup}
        />
      );
      break;
    case 'history':
      page = (
        <HistoryPage
          movies={movies}
          progress={progress}
          favorites={favorites}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onFavoriteGroup={toggleFavoriteGroup}
          onClearProgress={clearProgress}
          onClearProgressMany={clearProgressMany}
        />
      );
      break;
    case 'history-series':
      page = (
        <HistorySeriesPage
          series={route.series}
          movies={movies}
          progress={progress}
          favorites={favorites}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onClearProgress={clearProgress}
          onClearProgressMany={clearProgressMany}
        />
      );
      break;
    case 'folder':
      page = (
        <FolderPage
          folder={route.folder}
          movies={movies}
          progress={progress}
          favorites={favorites}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onFavoriteGroup={toggleFavoriteGroup}
        />
      );
      break;
    case 'collection':
      page = (
        <CollectionPage
          collection={route.collection}
          movies={movies}
          progress={progress}
          favorites={favorites}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onFavoriteGroup={toggleFavoriteGroup}
        />
      );
      break;
    case 'series':
      page = (
        <SeriesPage
          series={route.series}
          movies={movies}
          progress={progress}
          favorites={favorites}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onFavoriteGroup={toggleFavoriteGroup}
          onClearProgress={clearProgress}
        />
      );
      break;
    case 'search':
      page = (
        <SearchPage
          query={route.query}
          movies={movies}
          progress={progress}
          favorites={favorites}
          error={error}
          onDismissError={clearError}
          onFavorite={toggleFavorite}
          onFavoriteGroup={toggleFavoriteGroup}
        />
      );
      break;
    case 'settings':
      page = (
        <RouteErrorBoundary resetKey="settings">
          <Suspense fallback={<SkeletonPage />}>
            <SettingsPage
              prefs={prefs}
              error={error}
              onDismissError={clearError}
              userEmail={userEmail}
              onUpdatePrefs={onUpdatePrefs}
              onSignOut={signOut}
            />
          </Suspense>
        </RouteErrorBoundary>
      );
      break;
    case 'admin':
      page = isAdmin ? (
        <RouteErrorBoundary resetKey="admin">
          <Suspense fallback={<SkeletonPage />}>
            <AdminPage
              prefs={prefs}
              movies={movies}
              syncing={syncing}
              error={error}
              onDismissError={clearError}
              onUpdatePrefs={onUpdatePrefs}
              onSync={() => sync(true)}
              onRefreshMetadata={() => sync(true, true)}
              onNotify={notify}
            />
          </Suspense>
        </RouteErrorBoundary>
      ) : (
        <div className="page">
          <div className="empty-state">
            <h2 className="sentence">Admin access required</h2>
            <p>Only administrators can access this page.</p>
            <Link className="btn" to="/">
              Back to Home
            </Link>
          </div>
        </div>
      );
      break;
    case 'not-found':
      page = <NotFoundPage />;
      break;
  }

  return (
    <>
      <Layout
        route={route}
        folders={folders}
        activeFolder={activeFolder}
        syncing={syncing}
        collapsed={prefs.sidebarCollapsed}
        userEmail={userEmail}
        isAdmin={isAdmin}
        onSync={() => sync(true)}
        onToggleCollapse={() => onUpdatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })}
      >
        {page}
      </Layout>
      {toast}
    </>
  );
}
