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
import { buildSubtitleAudit, getLibraryStats } from '../catalog.ts';
import { Icon } from '../components/Icons.tsx';
import type { Preferences, SyncIntervalMinutes } from '../preferences.ts';

interface AdminPageProps {
  prefs: Preferences;
  movies: Movie[];
  syncing: boolean;
  error: string;
  onUpdatePrefs: (patch: Partial<Preferences>) => void;
  onSync: () => void;
  onRefreshMetadata: () => void;
  onNotify: (message: string) => void;
}

type StatusFilter = 'missing' | 'cached' | 'has' | 'all';
type TypeFilter = 'all' | 'movie' | 'episode';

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
  onUpdatePrefs,
  onSync,
  onRefreshMetadata,
  onNotify,
}: AdminPageProps) {
  const mountedRef = useRef(true);
  const abortBatchRef = useRef(false);
  const searchReqIdRef = useRef(0);

  const [cachedByMovie, setCachedByMovie] = useState<Record<string, SubtitleTrack[]>>({});
  const [loadingSubs, setLoadingSubs] = useState(true);
  const [subsError, setSubsError] = useState('');

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('missing');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortBatchRef.current = true;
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

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return auditItems.filter((item) => {
      if (statusFilter === 'missing' && item.hasSubtitles) return false;
      if (statusFilter === 'cached' && item.onlineSubtitles.length === 0) return false;
      if (statusFilter === 'has' && !item.hasSubtitles) return false;
      if (typeFilter !== 'all' && item.kind !== typeFilter) return false;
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
  }, [auditItems, statusFilter, typeFilter, query]);

  const visibleMissingIds = useMemo(
    () => filteredItems.filter((item) => !item.hasSubtitles).map((item) => item.movie.drive_file_id),
    [filteredItems],
  );

  const toggleSelect = useCallback(
    (id: string) => {
      if (batchRunning) return;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [batchRunning],
  );

  const selectAllVisible = useCallback(() => {
    if (batchRunning || !visibleMissingIds.length) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of visibleMissingIds) next.add(id);
      return next;
    });
  }, [batchRunning, visibleMissingIds]);

  const clearSelection = useCallback(() => {
    if (batchRunning) return;
    setSelectedIds(new Set());
  }, [batchRunning]);

  const runBatchDownload = useCallback(async () => {
    const ids = [...selectedIds];
    if (!ids.length || batchRunning) return;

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
  }, [selectedIds, batchRunning, batchLang, onNotify]);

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
      if (batchRunning) return;
      if (inlineSearch?.driveFileId === driveFileId) {
        searchReqIdRef.current += 1;
        setInlineSearch(null);
        return;
      }
      void executeInlineSearch(driveFileId, batchLang, '');
    },
    [batchRunning, inlineSearch?.driveFileId, batchLang, executeInlineSearch],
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

  const handleDeleteCached = useCallback(
    async (driveFileId: string, track: SubtitleTrack) => {
      const cacheId = track.cacheId ?? extractCachedSubtitleId(track.id);
      if (!cacheId) return;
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

  const countLabel = `${stats.totalVideos} video${stats.totalVideos === 1 ? '' : 's'}`;

  return (
    <div className="admin-page">
      <h1 className="page-title">Administration</h1>
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}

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
          <button
            className="btn"
            type="button"
            onClick={() => void loadCachedSubs()}
            disabled={loadingSubs || batchRunning}
          >
            <Icon name="refresh" size={14} className={loadingSubs ? 'spin' : ''} />
            <span>{loadingSubs ? 'Loading…' : 'Reload'}</span>
          </button>
        </div>

        <div className="admin-stats">
          <div className="stat-card">
            <div className="stat-label">With subtitles</div>
            <div className="stat-value">{withSubCount}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Cached in DB</div>
            <div className="stat-value">{cachedCount}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Missing subtitles</div>
            <div className="stat-value">{missingCount}</div>
          </div>
        </div>

        {subsError && (
          <div className="banner-error" role="alert">
            {subsError}
          </div>
        )}
        {batchBanner && (
          <div className="banner-error" role="alert">
            {batchBanner}
          </div>
        )}

        <div className="admin-sub-toolbar">
          <div className="admin-sub-filters">
            <div className="seg-inline" role="group" aria-label="Subtitle status filter">
              {(
                [
                  ['missing', `Missing (${missingCount})`],
                  ['cached', `Cached (${cachedCount})`],
                  ['has', `Has (${withSubCount})`],
                  ['all', `All (${auditItems.length})`],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={statusFilter === value ? 'active' : ''}
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="seg-inline" role="group" aria-label="Media type filter">
              {(
                [
                  ['all', 'All'],
                  ['movie', 'Movies'],
                  ['episode', 'Episodes'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={typeFilter === value ? 'active' : ''}
                  aria-pressed={typeFilter === value}
                  onClick={() => setTypeFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="search"
              className="admin-search-input"
              placeholder="Filter titles…"
              aria-label="Filter subtitle list"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="admin-sub-actions">
            <select
              className="s-select"
              aria-label="Batch subtitle language"
              value={batchLang}
              disabled={batchRunning}
              onChange={(e) => setBatchLang(e.target.value)}
            >
              {SUBTITLE_SEARCH_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>

            <button
              className="btn"
              type="button"
              onClick={selectAllVisible}
              disabled={batchRunning || visibleMissingIds.length === 0}
            >
              Select all visible
            </button>
            <button
              className="btn"
              type="button"
              onClick={clearSelection}
              disabled={batchRunning || selectedIds.size === 0}
            >
              Clear
            </button>

            {batchRunning ? (
              <button className="btn btn-pri" type="button" onClick={stopBatchDownload}>
                Stop ({batchProgress?.done ?? 0}/{batchProgress?.total ?? 0})
              </button>
            ) : (
              <button
                className="btn btn-pri"
                type="button"
                onClick={() => void runBatchDownload()}
                disabled={selectedIds.size === 0}
              >
                Download selected ({selectedIds.size})
              </button>
            )}
          </div>
        </div>

        <div className="admin-sub-list">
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

              return (
                <div key={id} className="admin-sub-item">
                  <div className="admin-sub-row">
                    {!item.hasSubtitles ? (
                      <input
                        type="checkbox"
                        className="admin-check"
                        checked={isSelected}
                        disabled={batchRunning}
                        aria-label={`Select ${item.displayTitle}`}
                        onChange={() => toggleSelect(id)}
                      />
                    ) : (
                      <span className="admin-check-spacer" aria-hidden="true" />
                    )}

                    <div className="admin-sub-main">
                      <div className="admin-sub-title-line">
                        <span className="admin-sub-title">{item.displayTitle}</span>
                        <span className="admin-badge">
                          {item.kind === 'episode' ? 'Episode' : 'Movie'}
                        </span>
                      </div>
                      {item.subtitle && <div className="s-hint">{item.subtitle}</div>}
                      <div className="admin-sub-tags">
                        {item.hasSubtitles ? (
                          allTracks.map((sub) =>
                            sub.source === 'online' ? (
                              <span key={sub.id} className="admin-badge ok cached-chip">
                                <span>{sub.label} (Online)</span>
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
                                <button
                                  type="button"
                                  className="admin-chip-btn danger"
                                  title="Remove from Supabase cache"
                                  aria-label={`Remove ${sub.label} from cache`}
                                  disabled={batchRunning || deletingSubId === sub.id}
                                  onClick={() => void handleDeleteCached(id, sub)}
                                >
                                  <Icon name="x" size={12} />
                                </button>
                              </span>
                            ) : (
                              <span key={sub.id} className="admin-badge ok">
                                {sub.label} (Drive)
                              </span>
                            ),
                          )
                        ) : (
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
                      {rowStatus?.message &&
                        (rowStatus.state === 'not-found' ||
                          rowStatus.state === 'error' ||
                          rowStatus.state === 'rate-limited') && (
                          <div className="admin-row-msg">{rowStatus.message}</div>
                        )}
                    </div>

                    <button
                      className="btn admin-search-toggle"
                      type="button"
                      disabled={batchRunning}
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
