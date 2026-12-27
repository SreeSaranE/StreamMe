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
  name: string;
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
  subtitle_file_id: string | null;
  subtitles?: SubtitleTrack[] | null;
  audio_tracks?: AudioTrackOption[] | null;
  kind?: 'movie' | 'episode' | null;
  collection_name?: string | null;
  series_name?: string | null;
  season?: number | null;
  episode?: number | null;
  episode_title?: string | null;
  series_poster_url?: string | null;
  series_overview?: string | null;
  added_at: string;
  synced_at: string;
}

export interface Progress {
  drive_file_id: string;
  position_seconds: number;
  duration_seconds: number;
  completed: boolean;
  updated_at: string;
}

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

export const syncLibrary = () => media<{ count: number }>('sync');

let token: { value: string; expiresAt: number } | null = null;
let pending: Promise<{ value: string; expiresAt: number }> | null = null;
let pendingForced: Promise<{ value: string; expiresAt: number }> | null = null;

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

export async function startStreaming() {
  if (!('serviceWorker' in navigator)) throw new Error('This browser cannot stream (no service worker).');
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'need-token') return;
    const force = Boolean(e.data?.force);
    const failedToken = typeof e.data?.failedToken === 'string' ? e.data.failedToken : undefined;
    getDriveToken(force, failedToken).then((t) => e.ports[0].postMessage(t), () => e.ports[0].postMessage(null));
  });
  navigator.serviceWorker.startMessages();
  await navigator.serviceWorker.register('/sw.js');
  if (navigator.serviceWorker.controller) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Streaming did not start. Reload the page.')), 8000);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

export async function signOut() {
  token = null;
  pending = null;
  pendingForced = null;
  navigator.serviceWorker?.controller?.postMessage({ type: 'forget-token' });
  await supabase.auth.signOut();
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
