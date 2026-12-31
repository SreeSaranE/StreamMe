import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { runStartup } from '@shared/api-core';
import type { DriveToken, Movie, Progress } from '@shared/types';
import {
  ApiError,
  deleteProgress,
  fetchLibrary,
  getDriveToken,
  saveProgress,
  setFavorite,
  setFavoriteGroup,
  syncLibrary,
} from '@/lib/api';
import { useAuth } from './AuthContext';
import { usePreferences } from './PreferencesContext';

interface LibraryContextValue {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  folders: string[];
  driveToken: DriveToken | null;
  ready: boolean;
  syncing: boolean;
  denied: boolean;
  error: string;
  refreshDriveToken: (force?: boolean, failedToken?: string) => Promise<DriveToken>;
  sync: (refreshMetadata?: boolean) => Promise<void>;
  retry: () => void;
  toggleFavorite: (movie: Movie) => Promise<void>;
  toggleFavoriteGroup: (groupMovies: Movie[]) => Promise<void>;
  recordProgress: (row: Progress) => Promise<void>;
  clearProgress: (driveFileId: string) => Promise<void>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { prefs } = usePreferences();

  const [movies, setMovies] = useState<Movie[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [driveToken, setDriveToken] = useState<DriveToken | null>(null);
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const syncingRef = useRef(false);
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const syncIntervalRef = useRef(prefs.syncIntervalMinutes);
  syncIntervalRef.current = prefs.syncIntervalMinutes;

  const userId = session?.user?.id ?? null;

  const refreshDriveToken = useCallback(async (force = false, failedToken?: string) => {
    const next = await getDriveToken(force, failedToken);
    setDriveToken(next);
    return next;
  }, []);

  const load = useCallback(async () => {
    const data = await fetchLibrary();
    setMovies(data.movies);
    setProgress(data.progress);
    setFavorites(data.favorites);
    return data.movies;
  }, []);

  const sync = useCallback(
    async (refreshMetadata = false) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      setError('');
      try {
        await syncLibrary({ refreshMetadata });
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Sync failed.');
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [load],
  );

  useEffect(() => {
    if (!userId) {
      setMovies([]);
      setProgress({});
      setFavorites(new Set());
      setDriveToken(null);
      setReady(false);
      setDenied(false);
      setError('');
      return;
    }

    let cancelled = false;
    setError('');
    setDenied(false);
    setReady(false);

    (async () => {
      try {
        const data = await runStartup({
          getDriveToken: () => refreshDriveToken(false),
          startStreaming: () => Promise.resolve(),
          fetchLibrary,
        });
        if (cancelled) return;
        setMovies(data.movies);
        setProgress(data.progress);
        setFavorites(data.favorites);
        setReady(true);

        const intervalMin = syncIntervalRef.current;
        if (intervalMin > 0) {
          const newest = Math.max(0, ...data.movies.map((m) => Date.parse(m.synced_at) || 0));
          if (Date.now() - newest > intervalMin * 60_000) {
            await sync(false);
          }
        }
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setDenied(true);
        } else {
          setError(e instanceof Error ? e.message : 'Failed to load library.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, retryCount, refreshDriveToken, sync]);

  const retry = useCallback(() => setRetryCount((n) => n + 1), []);

  const toggleFavorite = useCallback(async (movie: Movie) => {
    const id = movie.drive_file_id;
    const adding = !favoritesRef.current.has(id);
    setFavorites((prev) => {
      const next = new Set(prev);
      if (adding) next.add(id);
      else next.delete(id);
      return next;
    });
    try {
      await setFavorite(id, adding);
    } catch (e) {
      setFavorites((prev) => {
        const reverted = new Set(prev);
        if (adding) reverted.delete(id);
        else reverted.add(id);
        return reverted;
      });
      setError(e instanceof Error ? e.message : 'Failed to update My List.');
    }
  }, []);

  const toggleFavoriteGroup = useCallback(async (groupMovies: Movie[]) => {
    if (!groupMovies.length) return;
    const ids = [...new Set(groupMovies.map((m) => m.drive_file_id))];
    const prevSnapshot = new Set(favoritesRef.current);
    const adding = !ids.every((id) => prevSnapshot.has(id));
    setFavorites((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (adding) next.add(id);
        else next.delete(id);
      }
      return next;
    });
    try {
      await setFavoriteGroup(ids, adding);
    } catch (e) {
      setFavorites((prev) => {
        const reverted = new Set(prev);
        for (const id of ids) {
          if (prevSnapshot.has(id)) reverted.add(id);
          else reverted.delete(id);
        }
        return reverted;
      });
      setError(e instanceof Error ? e.message : 'Failed to update My List.');
    }
  }, []);

  const recordProgress = useCallback(async (row: Progress) => {
    const prevEntry = progressRef.current[row.drive_file_id];
    setProgress((prev) => ({ ...prev, [row.drive_file_id]: row }));
    try {
      await saveProgress(row);
    } catch (e) {
      setProgress((prev) => {
        if (prev[row.drive_file_id] !== row) return prev;
        const next = { ...prev };
        if (prevEntry === undefined) delete next[row.drive_file_id];
        else next[row.drive_file_id] = prevEntry;
        return next;
      });
      throw e;
    }
  }, []);

  const clearProgress = useCallback(async (driveFileId: string) => {
    try {
      await deleteProgress(driveFileId);
      setProgress((prev) => {
        const next = { ...prev };
        delete next[driveFileId];
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to clear watch history.');
    }
  }, []);

  const folders = useMemo(() => {
    const names = new Set<string>();
    for (const m of movies) {
      if (m.folder) names.add(m.folder);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [movies]);

  const value = useMemo<LibraryContextValue>(
    () => ({
      movies,
      progress,
      favorites,
      folders,
      driveToken,
      ready,
      syncing,
      denied,
      error,
      refreshDriveToken,
      sync,
      retry,
      toggleFavorite,
      toggleFavoriteGroup,
      recordProgress,
      clearProgress,
    }),
    [
      movies,
      progress,
      favorites,
      folders,
      driveToken,
      ready,
      syncing,
      denied,
      error,
      refreshDriveToken,
      sync,
      retry,
      toggleFavorite,
      toggleFavoriteGroup,
      recordProgress,
      clearProgress,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used within LibraryProvider');
  return ctx;
}
