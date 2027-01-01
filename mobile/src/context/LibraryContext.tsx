import * as Network from 'expo-network';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { runStartup } from '@shared/api-core';
import type { DriveToken, Movie, Progress } from '@shared/types';
import {
  ApiError,
  deleteProgress,
  deleteProgressGroup,
  fetchLibrary,
  getDriveToken,
  saveProgress,
  setFavorite,
  setFavoriteGroup,
  syncLibrary,
} from '@/lib/api';
import {
  clearPendingDeletes,
  clearPendingProgress,
  loadPendingDeletes,
  loadPendingProgress,
  savePendingDeletes,
  savePendingProgress,
} from '@/lib/downloads';
import { useAuth } from './AuthContext';
import { usePreferences } from './PreferencesContext';

interface LibraryContextValue {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
  folders: string[];
  driveToken: DriveToken | null;
  ready: boolean;
  loading: boolean;
  offline: boolean;
  isConnected: boolean;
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
  clearProgressGroup: (driveFileIds: string[]) => Promise<void>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

function mergeProgressWithPending(
  remote: Record<string, Progress>,
  pending: Record<string, Progress>,
  pendingDeletes: string[] = [],
): Record<string, Progress> {
  const merged = { ...remote };
  for (const id of pendingDeletes) {
    delete merged[id];
  }
  for (const [id, row] of Object.entries(pending)) {
    const existing = merged[id];
    if (!existing || (row.updated_at || '') >= (existing.updated_at || '')) {
      merged[id] = row;
    }
  }
  return merged;
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { prefs } = usePreferences();

  const [movies, setMovies] = useState<Movie[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [driveToken, setDriveToken] = useState<DriveToken | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);
  const [isConnected, setIsConnected] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const syncingRef = useRef(false);
  const flushingRef = useRef(false);
  const pendingOpChainRef = useRef<Promise<void>>(Promise.resolve());
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const syncIntervalRef = useRef(prefs.syncIntervalMinutes);
  syncIntervalRef.current = prefs.syncIntervalMinutes;

  const userId = session?.user?.id ?? null;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  const enqueuePendingOp = useCallback((op: () => Promise<void>): Promise<void> => {
    const next = pendingOpChainRef.current.then(op, op);
    pendingOpChainRef.current = next.catch(() => {});
    return next;
  }, []);

  const refreshDriveToken = useCallback(async (force = false, failedToken?: string) => {
    const next = await getDriveToken(force, failedToken);
    setDriveToken(next);
    return next;
  }, []);

  const flushPendingProgress = useCallback(async () => {
    if (flushingRef.current || !userIdRef.current || !isConnectedRef.current) return;
    flushingRef.current = true;
    try {
      // 1. Flush pending deletes first.
      let deletesSnapshot: string[] = [];
      await enqueuePendingOp(async () => {
        deletesSnapshot = await loadPendingDeletes();
      });

      const deletedIds = new Set<string>();
      for (const id of deletesSnapshot) {
        if (!userIdRef.current) break;
        try {
          await deleteProgress(id);
          deletedIds.add(id);
        } catch (e) {
          if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
            break;
          }
        }
      }

      if (deletedIds.size > 0) {
        await enqueuePendingOp(async () => {
          const latest = await loadPendingDeletes();
          const remaining = latest.filter((id) => !deletedIds.has(id));
          await savePendingDeletes(remaining);
        });
      }

      // 2. Flush pending progress upserts, preserving any newer rows recorded mid-flush.
      let pendingSnapshot: Record<string, Progress> = {};
      await enqueuePendingOp(async () => {
        pendingSnapshot = await loadPendingProgress();
      });

      const entries = Object.entries(pendingSnapshot);
      if (!entries.length) return;

      const flushedTimestamps = new Map<string, string>();
      for (const [id, row] of entries) {
        if (!userIdRef.current) break;
        try {
          await saveProgress(row);
          flushedTimestamps.set(id, row.updated_at);
        } catch (e) {
          if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
            break;
          }
        }
      }

      if (flushedTimestamps.size > 0) {
        await enqueuePendingOp(async () => {
          const latest = await loadPendingProgress();
          let changed = false;
          for (const [id, ts] of flushedTimestamps.entries()) {
            if (latest[id] && latest[id].updated_at === ts) {
              delete latest[id];
              changed = true;
            }
          }
          if (changed) {
            await savePendingProgress(latest);
          }
        });
      }
    } finally {
      flushingRef.current = false;
    }
  }, [enqueuePendingOp]);

  const queuePendingProgress = useCallback(
    (row: Progress) =>
      enqueuePendingOp(async () => {
        const [pending, deletes] = await Promise.all([loadPendingProgress(), loadPendingDeletes()]);
        pending[row.drive_file_id] = row;
        const nextDeletes = deletes.filter((id) => id !== row.drive_file_id);
        await Promise.all([
          savePendingProgress(pending),
          nextDeletes.length !== deletes.length ? savePendingDeletes(nextDeletes) : Promise.resolve(),
        ]);
      }),
    [enqueuePendingOp],
  );

  const queuePendingDelete = useCallback(
    (driveFileId: string) =>
      enqueuePendingOp(async () => {
        const [pending, deletes] = await Promise.all([loadPendingProgress(), loadPendingDeletes()]);
        if (pending[driveFileId]) {
          delete pending[driveFileId];
          await savePendingProgress(pending);
        }
        if (!deletes.includes(driveFileId)) {
          await savePendingDeletes([...deletes, driveFileId]);
        }
      }),
    [enqueuePendingOp],
  );

  const dequeuePendingProgressAndDelete = useCallback(
    (driveFileId: string) =>
      enqueuePendingOp(async () => {
        const [pending, deletes] = await Promise.all([loadPendingProgress(), loadPendingDeletes()]);
        if (pending[driveFileId]) {
          delete pending[driveFileId];
          await savePendingProgress(pending);
        }
        if (deletes.includes(driveFileId)) {
          await savePendingDeletes(deletes.filter((id) => id !== driveFileId));
        }
      }),
    [enqueuePendingOp],
  );

  useEffect(() => {
    let active = true;

    const applyState = (connected: boolean | undefined, reachable: boolean | null | undefined) => {
      const online = connected !== false && reachable !== false;
      if (active) {
        setIsConnected(online);
      }
      if (online && userIdRef.current) {
        void flushPendingProgress();
      }
    };

    Network.getNetworkStateAsync()
      .then((state) => applyState(state.isConnected, state.isInternetReachable))
      .catch(() => {});

    const netSub = Network.addNetworkStateListener((state) => {
      applyState(state.isConnected, state.isInternetReachable);
    });

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && userIdRef.current && isConnectedRef.current) {
        void flushPendingProgress();
      }
    });

    return () => {
      active = false;
      netSub.remove();
      appSub.remove();
    };
  }, [flushPendingProgress]);

  const load = useCallback(async () => {
    const [data, pending, pendingDeletes] = await Promise.all([
      fetchLibrary(),
      loadPendingProgress(),
      loadPendingDeletes(),
    ]);
    setMovies(data.movies);
    setProgress(mergeProgressWithPending(data.progress, pending, pendingDeletes));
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
      setLoading(false);
      setOffline(false);
      setDenied(false);
      setError('');
      void Promise.allSettled([clearPendingProgress(), clearPendingDeletes()]);
      return;
    }

    let cancelled = false;
    setError('');
    setDenied(false);
    setReady(false);
    setLoading(true);
    setOffline(false);

    (async () => {
      const [pending, pendingDeletes] = await Promise.all([
        loadPendingProgress(),
        loadPendingDeletes(),
      ]);
      try {
        const data = await runStartup({
          getDriveToken: () => refreshDriveToken(false),
          startStreaming: () => Promise.resolve(),
          fetchLibrary,
        });
        if (cancelled) return;
        setMovies(data.movies);
        setProgress(mergeProgressWithPending(data.progress, pending, pendingDeletes));
        setFavorites(data.favorites);
        setOffline(false);
        setReady(true);
        setLoading(false);

        void flushPendingProgress();

        const intervalMin = syncIntervalRef.current;
        if (intervalMin > 0) {
          const newest = Math.max(0, ...data.movies.map((m) => Date.parse(m.synced_at) || 0));
          if (Date.now() - newest > intervalMin * 60_000) {
            await sync(false);
          }
        }
      } catch (e) {
        if (cancelled) return;
        setLoading(false);
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setDenied(true);
        } else {
          setProgress(pending);
          setOffline(true);
          setError(e instanceof Error ? e.message : 'Failed to load library.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, retryCount, refreshDriveToken, sync, flushPendingProgress]);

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

  const recordProgress = useCallback(
    async (row: Progress) => {
      const prevEntry = progressRef.current[row.drive_file_id];
      setProgress((prev) => ({ ...prev, [row.drive_file_id]: row }));
      if (offlineRef.current || !isConnectedRef.current) {
        await queuePendingProgress(row);
        return;
      }
      try {
        await saveProgress(row);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setProgress((prev) => {
            if (prev[row.drive_file_id] !== row) return prev;
            const next = { ...prev };
            if (prevEntry === undefined) delete next[row.drive_file_id];
            else next[row.drive_file_id] = prevEntry;
            return next;
          });
          throw e;
        }
        await queuePendingProgress(row);
      }
    },
    [queuePendingProgress],
  );

  const queuePendingDeletes = useCallback(
    (driveFileIds: string[]) =>
      enqueuePendingOp(async () => {
        const [pending, deletes] = await Promise.all([loadPendingProgress(), loadPendingDeletes()]);
        let pendingChanged = false;
        const deleteSet = new Set(deletes);
        for (const id of driveFileIds) {
          if (pending[id]) {
            delete pending[id];
            pendingChanged = true;
          }
          deleteSet.add(id);
        }
        await Promise.all([
          pendingChanged ? savePendingProgress(pending) : Promise.resolve(),
          deleteSet.size !== deletes.length ? savePendingDeletes([...deleteSet]) : Promise.resolve(),
        ]);
      }),
    [enqueuePendingOp],
  );

  const dequeuePendingProgressAndDeletes = useCallback(
    (driveFileIds: string[]) =>
      enqueuePendingOp(async () => {
        const [pending, deletes] = await Promise.all([loadPendingProgress(), loadPendingDeletes()]);
        const idSet = new Set(driveFileIds);
        let pendingChanged = false;
        for (const id of idSet) {
          if (pending[id]) {
            delete pending[id];
            pendingChanged = true;
          }
        }
        const remainingDeletes = deletes.filter((id) => !idSet.has(id));
        await Promise.all([
          pendingChanged ? savePendingProgress(pending) : Promise.resolve(),
          remainingDeletes.length !== deletes.length
            ? savePendingDeletes(remainingDeletes)
            : Promise.resolve(),
        ]);
      }),
    [enqueuePendingOp],
  );

  const clearProgress = useCallback(
    async (driveFileId: string) => {
      setProgress((prev) => {
        const next = { ...prev };
        delete next[driveFileId];
        return next;
      });

      if (offlineRef.current || !isConnectedRef.current) {
        await queuePendingDelete(driveFileId);
        return;
      }

      try {
        await deleteProgress(driveFileId);
        await dequeuePendingProgressAndDelete(driveFileId);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setError(e instanceof Error ? e.message : 'Failed to clear watch history.');
          return;
        }
        await queuePendingDelete(driveFileId);
      }
    },
    [queuePendingDelete, dequeuePendingProgressAndDelete],
  );

  const clearProgressGroup = useCallback(
    async (driveFileIds: string[]) => {
      const ids = [...new Set(driveFileIds.filter(Boolean))];
      if (!ids.length) return;

      setProgress((prev) => {
        const next = { ...prev };
        for (const id of ids) delete next[id];
        return next;
      });

      if (offlineRef.current || !isConnectedRef.current) {
        await queuePendingDeletes(ids);
        return;
      }

      try {
        await deleteProgressGroup(ids);
        await dequeuePendingProgressAndDeletes(ids);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setError(e instanceof Error ? e.message : 'Failed to clear watch history.');
          return;
        }
        await queuePendingDeletes(ids);
      }
    },
    [queuePendingDeletes, dequeuePendingProgressAndDeletes],
  );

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
      loading,
      offline,
      isConnected,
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
      clearProgressGroup,
    }),
    [
      movies,
      progress,
      favorites,
      folders,
      driveToken,
      ready,
      loading,
      offline,
      isConnected,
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
      clearProgressGroup,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used within LibraryProvider');
  return ctx;
}
