import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  autoFetchOnlineSubtitle,
  deleteCachedSubtitle,
  downloadOnlineSubtitle,
  extractCachedSubtitleId,
  fetchAllCachedSubtitles,
  saveCachedSubtitleLocally,
  searchOnlineSubtitles,
  SUBTITLE_SEARCH_LANGUAGES,
  type Movie,
  type OnlineSubtitleCandidate,
  type SubtitleTrack,
} from '../api.ts';
import { buildSubtitleAudit, findRedundantCachedSubtitles, getLibraryStats } from '../catalog.ts';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { Icon } from '../components/Icons.tsx';
import type { Preferences, SyncIntervalMinutes } from '../preferences.ts';

interface AdminPageProps {
  prefs: Preferences;
  movies: Movie[];
  syncing: boolean;
  error: string;
  onDismissError: () => void;
  onUpdatePrefs: (patch: Partial<Preferences>) => void;
  onSync: () => void;
  onRefreshMetadata: () => void;
  onNotify: (message: string) => void;
}

type StatusFilter = 'missing' | 'cached' | 'has' | 'all';

interface BatchRowStatus {
  state: 'queued' | 'downloading' | 'downloaded' | 'not-found' | 'rate-limited' | 'error';
  message?: string;
}

interface InlineSearchState {
  driveFileId: string;
  lang: string;
  query: string;
  searching: boolean;
  searched: boolean;
  configured: boolean | null;
  candidates: OnlineSubtitleCandidate[];
  error: string;
  downloadingId: string | null;
}

const SYNC_INTERVALS: Array<{ value: SyncIntervalMinutes; label: string }> = [
  { value: 10, label: '10m' },
  { value: 30, label: '30m' },
  { value: 0, label: 'Off' },
];

function formatLastSynced(movies: Movie[]): string {
  const newest = Math.max(0, ...movies.map((m) => Date.parse(m.synced_at) || 0));
  if (!newest) return 'never';
  const diffMin = Math.floor((Date.now() - newest) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(newest).toLocaleDateString();
}

function mergeCachedTrack(
  prev: Record<string, SubtitleTrack[]>,
  driveFileId: string,
  track: SubtitleTrack,
): Record<string, SubtitleTrack[]> {
  const existing = prev[driveFileId] ?? [];
  if (existing.some((t) => t.id === track.id)) return prev;
  return { ...prev, [driveFileId]: [track, ...existing] };
}

function statusPillLabel(status: BatchRowStatus): string {
  switch (status.state) {
    case 'queued':
      return 'Queued';
    case 'downloading':
      return 'Downloading…';
    case 'downloaded':
      return 'Downloaded';
    case 'not-found':
      return 'Not found';
    case 'rate-limited':
      return 'Rate limited';
    case 'error':
      return 'Failed';
  }
}

export default function AdminPage({
  prefs,
  movies,
  syncing,
  error,
  onDismissError,
  onUpdatePrefs,
  onSync,
  onRefreshMetadata,
  onNotify,
}: AdminPageProps) {
  const mountedRef = useRef(true);
  const abortBatchRef = useRef(false);
  const searchReqIdRef = useRef(0);
  const confirmDeleteTimerRef = useRef<number | undefined>(undefined);
  const confirmCleanupTimerRef = useRef<number | undefined>(undefined);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const [cachedByMovie, setCachedByMovie] = useState<Record<string, SubtitleTrack[]>>({});
  const [loadingSubs, setLoadingSubs] = useState(true);
  const [subsError, setSubsError] = useState('');

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('missing');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [batchLang, setBatchLang] = useState('en');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [batchBanner, setBatchBanner] = useState('');
  const [batchStatus, setBatchStatus] = useState<Record<string, BatchRowStatus>>({});

  const [inlineSearch, setInlineSearch] = useState<InlineSearchState | null>(null);
  const [savingSubId, setSavingSubId] = useState<string | null>(null);
  const [deletingSubId, setDeletingSubId] = useState<string | null>(null);
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);
  const [confirmCleanup, setConfirmCleanup] = useState(false);
  const [cleaningRedundant, setCleaningRedundant] = useState(false);
  const busy = batchRunning || cleaningRedundant;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortBatchRef.current = true;
      window.clearTimeout(confirmDeleteTimerRef.current);
      window.clearTimeout(confirmCleanupTimerRef.current);
    };
  }, []);

  const loadCachedSubs = useCallback(async () => {
    setLoadingSubs(true);
    setSubsError('');
    try {
      const data = await fetchAllCachedSubtitles();
      if (mountedRef.current) setCachedByMovie(data);
    } catch (e) {
      if (mountedRef.current) {
        setSubsError(e instanceof Error ? e.message : 'Failed to load cached subtitles.');
      }
    } finally {
      if (mountedRef.current) setLoadingSubs(false);
    }
  }, []);

  useEffect(() => {
    void loadCachedSubs();
  }, [loadCachedSubs]);

  const stats = useMemo(() => getLibraryStats(movies), [movies]);
  const auditItems = useMemo(
    () => buildSubtitleAudit(movies, cachedByMovie),
    [movies, cachedByMovie],
  );

  const missingCount = useMemo(
    () => auditItems.filter((item) => !item.hasSubtitles).length,
    [auditItems],
  );
  const cachedCount = useMemo(
    () => auditItems.filter((item) => item.onlineSubtitles.length > 0).length,
    [auditItems],
  );
  const withSubCount = auditItems.length - missingCount;
  const redundantCached = useMemo(
    () => findRedundantCachedSubtitles(auditItems),
    [auditItems],
  );
  const seriesNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of auditItems) {
      if (item.kind !== 'episode') continue;
      const name = item.movie.series_name?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (!map.has(key)) map.set(key, name);
    }
    return [...map.values()].sort((a, b) => a.localeCompare(b));
  }, [auditItems]);

  useEffect(() => {
    if (redundantCached.length === 0 && confirmCleanup) {
      setConfirmCleanup(false);
    }
  }, [redundantCached.length, confirmCleanup]);

  useEffect(() => {
    if (!scopeFilter.startsWith('series:')) return;
    const selectedSeries = scopeFilter.slice('series:'.length).toLowerCase();
    const stillExists = seriesNames.some((name) => name.toLowerCase() === selectedSeries);
    if (!stillExists) setScopeFilter('all');
  }, [seriesNames, scopeFilter]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const selectedSeries = scopeFilter.startsWith('series:')
      ? scopeFilter.slice('series:'.length).toLowerCase()
      : '';
    return auditItems.filter((item) => {
      if (statusFilter === 'missing' && item.hasSubtitles) return false;
      if (statusFilter === 'cached' && item.onlineSubtitles.length === 0) return false;
      if (statusFilter === 'has' && !item.hasSubtitles) return false;
      if (scopeFilter === 'movie' && item.kind !== 'movie') return false;
      if (scopeFilter === 'episode' && item.kind !== 'episode') return false;
      if (selectedSeries) {
        if (item.kind !== 'episode') return false;
        if ((item.movie.series_name ?? '').trim().toLowerCase() !== selectedSeries) return false;
      }
      if (q) {
        const hay = [
          item.displayTitle,
          item.subtitle,
          item.movie.title,
          item.movie.series_name ?? '',
          item.movie.episode_title ?? '',
          item.movie.folder,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditItems, statusFilter, scopeFilter, query]);

  const visibleMissingIds = useMemo(
    () => filteredItems.filter((item) => !item.hasSubtitles).map((item) => item.movie.drive_file_id),
    [filteredItems],
  );
  const allVisibleSelected =
    visibleMissingIds.length > 0 && visibleMissingIds.every((id) => selectedIds.has(id));
  const someVisibleSelected =
    visibleMissingIds.length > 0 && visibleMissingIds.some((id) => selectedIds.has(id));
  const showCheckboxes = visibleMissingIds.length > 0;
  const showListBar = showCheckboxes || selectedIds.size > 0 || batchRunning;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected && !allVisibleSelected;
    }
  }, [someVisibleSelected, allVisibleSelected]);

  const toggleSelect = useCallback(
    (id: string) => {
      if (busy) return;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [busy],
  );

  const toggleSelectAllVisible = useCallback(() => {
    if (busy || !visibleMissingIds.length) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = visibleMissingIds.every((id) => next.has(id));
      for (const id of visibleMissingIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, [busy, visibleMissingIds]);

  const clearSelection = useCallback(() => {
    if (busy) return;
    setSelectedIds(new Set());
  }, [busy]);

  const runBatchDownload = useCallback(async () => {
    const ids = [...selectedIds];
    if (!ids.length || busy) return;

    abortBatchRef.current = false;
    setBatchRunning(true);
    setBatchBanner('');
    setBatchProgress({ done: 0, total: ids.length });
    setInlineSearch(null);
    setBatchStatus((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = { state: 'queued' };
      return next;
    });

    let downloaded = 0;
    let done = 0;
    let stoppedReason = '';

    for (const id of ids) {
      if (abortBatchRef.current || !mountedRef.current) {
        stoppedReason = 'stopped';
        break;
      }

      setBatchStatus((prev) => ({
        ...prev,
        [id]: { state: 'downloading' },
      }));

      try {
        const res = await autoFetchOnlineSubtitle(id, batchLang);
        if (!mountedRef.current) break;

        if (res.configured === false) {
          stoppedReason = 'unconfigured';
          setBatchBanner(
            'Online subtitle providers are not configured. Set SUBDL_API_KEY or OPENSUBTITLES_API_KEY in Supabase Edge Function secrets.',
          );
          setBatchStatus((prev) => {
            const next = { ...prev };
            for (const rem of ids.slice(done)) {
              delete next[rem];
            }
            return next;
          });
          break;
        }

        if (res.track) {
          const track = res.track;
          downloaded += 1;
          setCachedByMovie((prev) => mergeCachedTrack(prev, id, track));
          setSelectedIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
          setBatchStatus((prev) => ({
            ...prev,
            [id]: { state: 'downloaded', message: track.label },
          }));
        } else {
          setBatchStatus((prev) => ({
            ...prev,
            [id]: { state: 'not-found', message: 'No match found — try Search' },
          }));
        }
      } catch (e) {
        if (!mountedRef.current) break;
        const msg = e instanceof Error ? e.message : 'Download failed';
        if (e instanceof ApiError && e.status === 429) {
          stoppedReason = 'rate-limited';
          setBatchBanner(`Daily subtitle quota reached: ${msg}`);
          setBatchStatus((prev) => {
            const next = { ...prev };
            next[id] = { state: 'rate-limited', message: msg };
            for (const rem of ids.slice(done + 1)) {
              delete next[rem];
            }
            return next;
          });
          done += 1;
          setBatchProgress({ done, total: ids.length });
          break;
        }
        setBatchStatus((prev) => ({
          ...prev,
          [id]: { state: 'error', message: msg },
        }));
      }

      done += 1;
      if (mountedRef.current) setBatchProgress({ done, total: ids.length });
    }

    if (stoppedReason === 'stopped' && mountedRef.current) {
      setBatchStatus((prev) => {
        const next = { ...prev };
        for (const id of ids) {
          if (next[id]?.state === 'queued') delete next[id];
        }
        return next;
      });
    }

    if (mountedRef.current) {
      setBatchRunning(false);
      setBatchProgress(null);
      if (downloaded > 0) {
        onNotify(
          ids.length === 1
            ? 'Subtitle downloaded'
            : `Downloaded ${downloaded} of ${ids.length} subtitles`,
        );
      } else if (!stoppedReason) {
        onNotify('No matching subtitles found');
      }
    }
  }, [selectedIds, busy, batchLang, onNotify]);

  const stopBatchDownload = useCallback(() => {
    abortBatchRef.current = true;
  }, []);

  const executeInlineSearch = useCallback(
    async (driveFileId: string, lang: string, searchQuery: string) => {
      const reqId = ++searchReqIdRef.current;
      setInlineSearch({
        driveFileId,
        lang,
        query: searchQuery,
        searching: true,
        searched: false,
        configured: null,
        candidates: [],
        error: '',
        downloadingId: null,
      });
      try {
        const res = await searchOnlineSubtitles(driveFileId, { lang, query: searchQuery });
        if (!mountedRef.current || reqId !== searchReqIdRef.current) return;
        setInlineSearch((prev) =>
          prev && prev.driveFileId === driveFileId
            ? {
                ...prev,
                searching: false,
                searched: true,
                configured: res.configured,
                candidates: res.candidates,
              }
            : prev,
        );
      } catch (e) {
        if (!mountedRef.current || reqId !== searchReqIdRef.current) return;
        setInlineSearch((prev) =>
          prev && prev.driveFileId === driveFileId
            ? {
                ...prev,
                searching: false,
                searched: true,
                error: e instanceof Error ? e.message : 'Search failed.',
              }
            : prev,
        );
      }
    },
    [],
  );

  const toggleInlineSearch = useCallback(
    (driveFileId: string) => {
      if (busy) return;
      if (inlineSearch?.driveFileId === driveFileId) {
        searchReqIdRef.current += 1;
        setInlineSearch(null);
        return;
      }
      void executeInlineSearch(driveFileId, batchLang, '');
    },
    [busy, inlineSearch?.driveFileId, batchLang, executeInlineSearch],
  );

  const handleCandidateDownload = useCallback(
    async (driveFileId: string, candidate: OnlineSubtitleCandidate) => {
      const candKey = `${candidate.provider}:${candidate.providerSubId}`;
      setInlineSearch((prev) =>
        prev && prev.driveFileId === driveFileId
          ? { ...prev, downloadingId: candKey, error: '' }
          : prev,
      );
      try {
        const res = await downloadOnlineSubtitle(driveFileId, candidate);
        if (!mountedRef.current) return;
        if (res.track) {
          const track = res.track;
          setCachedByMovie((prev) => mergeCachedTrack(prev, driveFileId, track));
          setSelectedIds((prev) => {
            const next = new Set(prev);
            next.delete(driveFileId);
            return next;
          });
          setBatchStatus((prev) => ({
            ...prev,
            [driveFileId]: { state: 'downloaded', message: track.label },
          }));
          setInlineSearch(null);
          onNotify('Subtitle downloaded');
        } else {
          setInlineSearch((prev) =>
            prev && prev.driveFileId === driveFileId
              ? { ...prev, downloadingId: null, error: 'Could not download subtitle.' }
              : prev,
          );
        }
      } catch (e) {
        if (!mountedRef.current) return;
        setInlineSearch((prev) =>
          prev && prev.driveFileId === driveFileId
            ? {
                ...prev,
                downloadingId: null,
                error: e instanceof Error ? e.message : 'Download failed.',
              }
            : prev,
        );
      }
    },
    [onNotify],
  );

  const handleSaveLocal = useCallback(
    async (movie: Movie, track: SubtitleTrack) => {
      setSavingSubId(track.id);
      setSubsError('');
      try {
        const filename = await saveCachedSubtitleLocally(movie, track);
        if (mountedRef.current) onNotify(`Saved ${filename}`);
      } catch (e) {
        if (mountedRef.current) {
          setSubsError(e instanceof Error ? e.message : 'Failed to download subtitle.');
        }
      } finally {
        if (mountedRef.current) setSavingSubId((prev) => (prev === track.id ? null : prev));
      }
    },
    [onNotify],
  );

  const requestDeleteCached = useCallback((subId: string) => {
    setConfirmDeleteSubId(subId);
    window.clearTimeout(confirmDeleteTimerRef.current);
    confirmDeleteTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setConfirmDeleteSubId((prev) => (prev === subId ? null : prev));
    }, 4000);
  }, []);

  const handleDeleteCached = useCallback(
    async (driveFileId: string, track: SubtitleTrack) => {
      const cacheId = track.cacheId ?? extractCachedSubtitleId(track.id);
      if (!cacheId) return;
      window.clearTimeout(confirmDeleteTimerRef.current);
      setConfirmDeleteSubId(null);
      setDeletingSubId(track.id);
      setSubsError('');
      try {
        await deleteCachedSubtitle(cacheId);
        if (!mountedRef.current) return;
        setCachedByMovie((prev) => {
          const rest = (prev[driveFileId] ?? []).filter((t) => t.id !== track.id);
          if (rest.length === 0) {
            const next = { ...prev };
            delete next[driveFileId];
            return next;
          }
          return { ...prev, [driveFileId]: rest };
        });
        onNotify('Removed cached subtitle');
      } catch (e) {
        if (mountedRef.current) {
          setSubsError(e instanceof Error ? e.message : 'Could not remove cached subtitle.');
        }
      } finally {
        if (mountedRef.current) setDeletingSubId((prev) => (prev === track.id ? null : prev));
      }
    },
    [onNotify],
  );

  const handleCleanupRedundant = useCallback(async () => {
    if (!redundantCached.length || cleaningRedundant || batchRunning) return;
    if (!confirmCleanup) {
      setConfirmCleanup(true);
      window.clearTimeout(confirmCleanupTimerRef.current);
      confirmCleanupTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setConfirmCleanup(false);
      }, 5000);
      return;
    }

    window.clearTimeout(confirmCleanupTimerRef.current);
    setConfirmCleanup(false);
    setCleaningRedundant(true);
    setSubsError('');
    let removed = 0;

    for (const { driveFileId, track } of redundantCached) {
      if (!mountedRef.current) break;
      const cacheId = track.cacheId ?? extractCachedSubtitleId(track.id);
      if (!cacheId) continue;
      try {
        await deleteCachedSubtitle(cacheId);
        if (!mountedRef.current) break;
        removed += 1;
        setCachedByMovie((prev) => {
          const rest = (prev[driveFileId] ?? []).filter((t) => t.id !== track.id);
          if (rest.length === 0) {
            const next = { ...prev };
            delete next[driveFileId];
            return next;
          }
          return { ...prev, [driveFileId]: rest };
        });
      } catch (e) {
        if (mountedRef.current) {
          setSubsError(e instanceof Error ? e.message : 'Failed to remove redundant subtitle.');
        }
        break;
      }
    }

    if (mountedRef.current) {
      setCleaningRedundant(false);
      if (removed > 0) {
        onNotify(`Removed ${removed} redundant cached subtitle${removed === 1 ? '' : 's'}`);
      }
    }
  }, [redundantCached, cleaningRedundant, batchRunning, confirmCleanup, onNotify]);

  const countLabel = `${stats.totalVideos} video${stats.totalVideos === 1 ? '' : 's'}`;

  return (
    <div className="admin-page">
      <h1 className="page-title">Administration</h1>
      <ErrorBanner message={error} onDismiss={onDismissError} />

      <section className="sec">
        <h2 className="sec-title">Media</h2>
        <div className="admin-stats">
          <div className="stat-card">
            <div className="stat-label">Movies</div>
            <div className="stat-value">{stats.movieCount}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Series</div>
            <div className="stat-value">{stats.seriesCount}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Episodes</div>
            <div className="stat-value">{stats.episodeCount}</div>
            {stats.extraCount > 0 && (
              <div className="stat-hint">includes {stats.extraCount} extra{stats.extraCount === 1 ? '' : 's'}</div>
            )}
          </div>
        </div>

        <div className="sec-box">
          <div className="s-row">
            <div>
              <div className="s-label">Google Drive sync</div>
              <div className="s-hint">
                {countLabel} · Last synced {formatLastSynced(movies)}
              </div>
            </div>
            <button className="btn btn-pri" type="button" onClick={onSync} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Sync now'}
            </button>
          </div>
          <div className="s-row">
            <div>
              <div className="s-label">TMDB metadata</div>
              <div className="s-hint">
                Re-fetch posters and descriptions for movies and series (up to 60 per sync).
              </div>
            </div>
            <button className="btn" type="button" onClick={onRefreshMetadata} disabled={syncing}>
              {syncing ? 'Refreshing…' : 'Refresh metadata'}
            </button>
          </div>
          <div className="s-row">
            <div className="s-label">Auto-sync on open</div>
            <div className="seg-inline" role="group" aria-label="Auto-sync on open">
              {SYNC_INTERVALS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={prefs.syncIntervalMinutes === opt.value ? 'active' : ''}
                  aria-pressed={prefs.syncIntervalMinutes === opt.value}
                  onClick={() => onUpdatePrefs({ syncIntervalMinutes: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="sec">
        <div className="admin-sec-head">
          <h2 className="sec-title">Subtitles</h2>
          <div className="admin-sec-actions">
            {redundantCached.length > 0 && (
              <button
                className={confirmCleanup ? 'btn btn-sm btn-danger' : 'btn btn-sm'}
                type="button"
                disabled={busy}
                onClick={() => void handleCleanupRedundant()}
              >
                {cleaningRedundant
                  ? 'Cleaning…'
                  : confirmCleanup
                    ? `Confirm remove (${redundantCached.length})`
                    : `Clean cache (${redundantCached.length})`}
              </button>
            )}
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => void loadCachedSubs()}
              disabled={loadingSubs || busy}
            >
              <Icon name="refresh" size={13} className={loadingSubs ? 'spin' : ''} />
              <span>{loadingSubs ? 'Loading…' : 'Reload'}</span>
            </button>
          </div>
        </div>

        <ErrorBanner message={subsError} onDismiss={() => setSubsError('')} />
        <ErrorBanner message={batchBanner} onDismiss={() => setBatchBanner('')} />

        <div className="admin-sub-bar">
          <div className="seg-inline" role="group" aria-label="Subtitle status filter">
            {(
              [
                ['missing', 'Missing', missingCount],
                ['cached', 'Cached', cachedCount],
                ['has', 'Has', withSubCount],
                ['all', 'All', auditItems.length],
              ] as const
            ).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                className={statusFilter === value ? 'active' : ''}
                aria-pressed={statusFilter === value}
                onClick={() => setStatusFilter(value)}
              >
                <span>{label}</span>
                <span className="seg-count">{count}</span>
              </button>
            ))}
          </div>

          <select
            className="s-select admin-scope-select"
            aria-label="Filter by type or series"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value)}
          >
            <option value="all">All media</option>
            <option value="movie">Movies</option>
            <option value="episode">All episodes</option>
            {seriesNames.length > 0 && (
              <optgroup label="Series">
                {seriesNames.map((name) => (
                  <option key={name} value={`series:${name}`}>
                    {name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <input
            type="search"
            className="admin-search-input"
            placeholder="Filter titles…"
            aria-label="Filter subtitle list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="admin-sub-list">
          {showListBar && (
            <div className="admin-list-bar">
              <div className="admin-list-bar-left">
                {showCheckboxes ? (
                  <label className="admin-select-all">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      className="admin-check"
                      checked={allVisibleSelected}
                      disabled={busy}
                      onChange={toggleSelectAllVisible}
                    />
                    <span>
                      {selectedIds.size > 0 ? `${selectedIds.size} selected` : 'Select all'}
                    </span>
                  </label>
                ) : (
                  <span className="admin-select-all">
                    {selectedIds.size > 0 ? `${selectedIds.size} selected` : ''}
                  </span>
                )}
                {selectedIds.size > 0 && !busy && (
                  <button
                    type="button"
                    className="admin-text-btn"
                    onClick={clearSelection}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="admin-list-bar-right">
                <select
                  className="s-select admin-lang-select"
                  aria-label="Batch subtitle language"
                  value={batchLang}
                  disabled={busy}
                  onChange={(e) => setBatchLang(e.target.value)}
                >
                  {SUBTITLE_SEARCH_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
                {batchRunning ? (
                  <button className="btn btn-sm btn-pri" type="button" onClick={stopBatchDownload}>
                    Stop ({batchProgress?.done ?? 0}/{batchProgress?.total ?? 0})
                  </button>
                ) : (
                  <button
                    className="btn btn-sm btn-pri"
                    type="button"
                    onClick={() => void runBatchDownload()}
                    disabled={busy || selectedIds.size === 0}
                  >
                    {selectedIds.size > 0 ? `Download (${selectedIds.size})` : 'Download'}
                  </button>
                )}
              </div>
            </div>
          )}

          {filteredItems.length === 0 ? (
            <div className="admin-sub-empty">
              {loadingSubs
                ? 'Loading subtitle status…'
                : statusFilter === 'missing'
                  ? 'No items missing subtitles.'
                  : statusFilter === 'cached'
                    ? 'No cached online subtitles in Supabase.'
                    : 'No matching videos.'}
            </div>
          ) : (
            filteredItems.map((item) => {
              const id = item.movie.drive_file_id;
              const isSelected = selectedIds.has(id);
              const rowStatus = batchStatus[id];
              const isSearchOpen = inlineSearch?.driveFileId === id;
              const allTracks = [...item.driveSubtitles, ...item.onlineSubtitles];
              const showMissingPill = !item.hasSubtitles && statusFilter === 'all';
              const showTags = item.hasSubtitles || showMissingPill || Boolean(rowStatus);

              return (
                <div key={id} className="admin-sub-item">
                  <div className="admin-sub-row">
                    {showCheckboxes &&
                      (!item.hasSubtitles ? (
                        <input
                          type="checkbox"
                          className="admin-check"
                          checked={isSelected}
                          disabled={busy}
                          aria-label={`Select ${item.displayTitle}`}
                          onChange={() => toggleSelect(id)}
                        />
                      ) : (
                        <span className="admin-check-spacer" aria-hidden="true" />
                      ))}

                    <div className="admin-sub-main">
                      <div className="admin-sub-title">{item.displayTitle}</div>
                      {item.subtitle && <div className="s-hint">{item.subtitle}</div>}
                      {showTags && (
                        <div className="admin-sub-tags">
                          {item.hasSubtitles
                            ? allTracks.map((sub) =>
                                sub.source === 'online' ? (
                                  <span key={sub.id} className="admin-badge ok cached-chip">
                                    <span>{sub.label}</span>
                                    <button
                                      type="button"
                                      className="admin-chip-btn"
                                      title="Download to device for Google Drive"
                                      aria-label={`Download ${sub.label} subtitle`}
                                      disabled={savingSubId === sub.id || deletingSubId === sub.id}
                                      onClick={() => void handleSaveLocal(item.movie, sub)}
                                    >
                                      <Icon name="download" size={12} />
                                    </button>
                                    {confirmDeleteSubId === sub.id ? (
                                      <button
                                        type="button"
                                        className="admin-chip-confirm"
                                        aria-label={`Confirm remove ${sub.label} from cache`}
                                        disabled={busy || deletingSubId === sub.id}
                                        onClick={() => void handleDeleteCached(id, sub)}
                                      >
                                        Remove?
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="admin-chip-btn danger"
                                        title="Remove from Supabase cache"
                                        aria-label={`Remove ${sub.label} from cache`}
                                        disabled={busy || deletingSubId === sub.id}
                                        onClick={() => requestDeleteCached(sub.id)}
                                      >
                                        <Icon name="x" size={12} />
                                      </button>
                                    )}
                                  </span>
                                ) : (
                                  <span key={sub.id} className="admin-badge ok">
                                    {sub.label} · Drive
                                  </span>
                                ),
                              )
                            : showMissingPill && (
                                <span className="admin-badge missing">Missing</span>
                              )}
                          {rowStatus && (
                            <span
                              className={`admin-badge status-${rowStatus.state}`}
                              title={rowStatus.message}
                            >
                              {statusPillLabel(rowStatus)}
                            </span>
                          )}
                        </div>
                      )}
                      {rowStatus?.message &&
                        (rowStatus.state === 'not-found' ||
                          rowStatus.state === 'error' ||
                          rowStatus.state === 'rate-limited') && (
                          <div className="admin-row-msg">{rowStatus.message}</div>
                        )}
                    </div>

                    <button
                      className="btn btn-sm admin-search-toggle"
                      type="button"
                      disabled={busy}
                      onClick={() => toggleInlineSearch(id)}
                    >
                      {isSearchOpen ? 'Close' : 'Search'}
                    </button>
                  </div>

                  {isSearchOpen && inlineSearch && (
                    <div className="admin-inline-search">
                      <form
                        className="admin-inline-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void executeInlineSearch(id, inlineSearch.lang, inlineSearch.query);
                        }}
                      >
                        <select
                          className="s-select"
                          aria-label="Subtitle search language"
                          value={inlineSearch.lang}
                          disabled={inlineSearch.searching}
                          onChange={(e) =>
                            setInlineSearch((prev) =>
                              prev && prev.driveFileId === id
                                ? { ...prev, lang: e.target.value }
                                : prev,
                            )
                          }
                        >
                          {SUBTITLE_SEARCH_LANGUAGES.map((lang) => (
                            <option key={lang.code} value={lang.code}>
                              {lang.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          className="admin-search-input"
                          placeholder="Custom search query…"
                          value={inlineSearch.query}
                          onChange={(e) =>
                            setInlineSearch((prev) =>
                              prev && prev.driveFileId === id
                                ? { ...prev, query: e.target.value }
                                : prev,
                            )
                          }
                        />
                        <button
                          className="btn btn-pri"
                          type="submit"
                          disabled={inlineSearch.searching}
                        >
                          {inlineSearch.searching ? 'Searching…' : 'Search'}
                        </button>
                      </form>

                      {inlineSearch.error && (
                        <div className="sub-err">{inlineSearch.error}</div>
                      )}

                      {inlineSearch.searched && inlineSearch.configured === false && (
                        <div className="sub-hint">
                          Online subtitle providers are not configured. Set SUBDL_API_KEY or
                          OPENSUBTITLES_API_KEY in Supabase secrets.
                        </div>
                      )}

                      {inlineSearch.searched &&
                        inlineSearch.configured !== false &&
                        inlineSearch.candidates.length === 0 &&
                        !inlineSearch.error && (
                          <div className="sub-hint">No matching subtitles found.</div>
                        )}

                      {inlineSearch.candidates.length > 0 && (
                        <div className="admin-candidates">
                          {inlineSearch.candidates.map((cand) => {
                            const candKey = `${cand.provider}:${cand.providerSubId}`;
                            const isDl = inlineSearch.downloadingId === candKey;
                            const meta = [
                              cand.provider === 'subdl' ? 'SubDL' : 'OpenSubtitles',
                              cand.hi ? 'HI' : '',
                              cand.downloadCount > 0 ? `${cand.downloadCount} dl` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ');
                            return (
                              <div key={candKey} className="admin-cand-row">
                                <div className="admin-cand-body">
                                  <div className="admin-cand-title">{cand.releaseName}</div>
                                  <div className="s-hint">{meta}</div>
                                </div>
                                <button
                                  className="btn"
                                  type="button"
                                  disabled={Boolean(inlineSearch.downloadingId)}
                                  onClick={() => void handleCandidateDownload(id, cand)}
                                >
                                  {isDl ? 'Downloading…' : 'Download'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
