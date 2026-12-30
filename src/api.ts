import { createClient, FunctionsHttpError } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);

export interface SubtitleTrack {
  id: string;
  lang: string;
  label: string;
}

export interface AudioTrackOption {
  id: string;
  lang: string;
  label: string;
  mime_type: string;
  size: number;
}

export interface Movie {
  drive_file_id: string;
  name?: string;
  title: string;
  year: number | null;
  folder: string;
  mime_type: string;
  size: number;
  duration_seconds: number | null;
  poster_file_id: string | null;
  poster_mime_type: string | null;
  poster_url: string | null;
  overview: string | null;
  subtitles?: SubtitleTrack[] | null;
  audio_tracks?: AudioTrackOption[] | null;
  kind?: 'movie' | 'episode' | null;
  collection_name?: string | null;
  series_name?: string | null;
  season?: number | null;
  episode?: number | null;
  episode_title?: string | null;
  // Hydrated client-side from public.series.
  series_poster_url?: string | null;
  series_overview?: string | null;
  added_at: string;
  synced_at: string;
}

export interface SeriesMeta {
  series_key: string;
  name?: string;
  poster_url: string | null;
  overview: string | null;
  synced_at?: string;
}

export interface Progress {
  drive_file_id: string;
  position_seconds: number;
  duration_seconds: number;
  completed: boolean;
  updated_at: string;
}

export const MOVIE_SELECT_COLUMNS =
  'drive_file_id, title, year, folder, mime_type, size, duration_seconds, poster_file_id, poster_mime_type, poster_url, overview, subtitles, audio_tracks, kind, collection_name, series_name, season, episode, episode_title, added_at, synced_at';

export const PROGRESS_SELECT_COLUMNS =
  'drive_file_id, position_seconds, duration_seconds, completed, updated_at';

export const SERIES_SELECT_COLUMNS = 'series_key, poster_url, overview';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function media<T>(action: 'token' | 'sync', extra?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('media', {
    body: { action, ...extra },
  });
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => ({}));
    throw new ApiError(body.error ?? error.message, error.context.status);
  }
  if (error) throw error;
  return data as T;
}

const PAGE_SIZE = 1000;

export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  if (pageSize <= 0) throw new RangeError('pageSize must be positive');
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

export const syncLibrary = (options?: { refreshMetadata?: boolean }) =>
  media<{ count: number }>(
    'sync',
    options?.refreshMetadata ? { refreshMetadata: true } : undefined,
  );

let token: { value: string; expiresAt: number } | null = null;
let pending: Promise<{ value: string; expiresAt: number }> | null = null;
let pendingForced: Promise<{ value: string; expiresAt: number }> | null = null;
let authAccessToken: string | null = null;

export function setAuthToken(accessToken: string | null) {
  authAccessToken = accessToken;
}

export async function getDriveToken(force = false, failedToken?: string) {
  if (force) {
    if (failedToken && token && token.value !== failedToken && token.expiresAt - Date.now() > 5 * 60_000) {
      return token;
    }
    if (!pendingForced) {
      if (!failedToken || token?.value === failedToken) token = null;
      pendingForced = media<{ accessToken: string; expiresAt: number }>('token', { force: true })
        .then((t) => (token = { value: t.accessToken, expiresAt: t.expiresAt }))
        .finally(() => (pendingForced = null));
    }
    return pendingForced;
  }

  if (pendingForced) return pendingForced;
  if (token && token.expiresAt - Date.now() > 5 * 60_000) return token;
  pending ??= media<{ accessToken: string; expiresAt: number }>('token')
    .then((t) => (token = { value: t.accessToken, expiresAt: t.expiresAt }))
    .finally(() => (pending = null));
  return pending;
}

let streamingPromise: Promise<void> | null = null;
let streamingReady = false;
let swMessageListenerAttached = false;

function handleServiceWorkerMessage(e: MessageEvent) {
  if (e.data?.type !== 'need-token') return;
  const port = e.ports?.[0];
  if (!port) return;
  const force = Boolean(e.data?.force);
  const failedToken = typeof e.data?.failedToken === 'string' ? e.data.failedToken : undefined;
  getDriveToken(force, failedToken).then(
    (t) => port.postMessage(t),
    () => port.postMessage(null),
  );
}

export function startStreaming(): Promise<void> {
  if (streamingReady && typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    return Promise.resolve();
  }
  if (streamingPromise) return streamingPromise;

  const run = (async () => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      throw new Error('This browser cannot stream (no service worker).');
    }
    if (!swMessageListenerAttached) {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
      navigator.serviceWorker.startMessages?.();
      swMessageListenerAttached = true;
    }
    await navigator.serviceWorker.register('/sw.js');
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve, reject) => {
        const onControllerChange = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
          reject(new Error('Streaming did not start. Retry or reload the page.'));
        }, 8000);
        navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, { once: true });
      });
    }
    streamingReady = true;
  })().finally(() => {
    if (streamingPromise === run) streamingPromise = null;
  });

  streamingPromise = run;
  return run;
}

export async function runStartup<T>(steps: {
  getDriveToken: () => Promise<unknown>;
  startStreaming: () => Promise<void>;
  fetchLibrary: () => Promise<T>;
}): Promise<T> {
  const tokenP = steps.getDriveToken();
  const streamP = steps.startStreaming();
  const libraryP = steps.fetchLibrary();

  // Attach no-op handlers so early rejections never surface as unhandledrejection
  // while preserving deterministic error priority (auth -> streaming -> library).
  streamP.catch(() => {});
  libraryP.catch(() => {});

  await tokenP;
  await streamP;
  return await libraryP;
}

export async function saveProgress(
  row: Progress,
  options?: { keepalive?: boolean },
): Promise<void> {
  if (options?.keepalive) {
    const baseUrl = import.meta.env.VITE_SUPABASE_URL;
    const apiKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const accessToken =
      authAccessToken ?? (await supabase.auth.getSession?.())?.data?.session?.access_token ?? null;
    if (baseUrl && apiKey && accessToken && typeof fetch === 'function') {
      const url = `${baseUrl.replace(/\/$/, '')}/rest/v1/watch_progress?on_conflict=user_id,drive_file_id`;
      const res = await fetch(url, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey,
          Authorization: `Bearer ${accessToken}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(row),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new ApiError(text || `Failed to save progress (${res.status})`, res.status);
      }
      return;
    }
  }

  const { error } = await supabase
    .from('watch_progress')
    .upsert(row, { onConflict: 'user_id,drive_file_id' });
  if (error) {
    const message = error.message || 'Failed to save progress';
    throw error instanceof Error ? error : new Error(message);
  }
}

export async function signOut() {
  token = null;
  pending = null;
  pendingForced = null;
  authAccessToken = null;
  navigator.serviceWorker?.controller?.postMessage({ type: 'forget-token' });
  await supabase.auth.signOut();
  if (typeof location !== 'undefined' && typeof location.replace === 'function') {
    location.replace(`${location.origin}/`);
  }
}

export function driveUrl(id: string, type: string, size?: number) {
  const q = new URLSearchParams({ type, ...(size ? { size: String(size) } : {}) });
  return `/drive/${id}?${q}`;
}

export function posterSrc(movie: Movie): string | null {
  if (movie.poster_file_id && movie.poster_mime_type) {
    return driveUrl(movie.poster_file_id, movie.poster_mime_type);
  }
  return movie.poster_url || movie.series_poster_url || null;
}
