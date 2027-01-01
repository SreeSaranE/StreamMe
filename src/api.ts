import { createClient, FunctionsHttpError } from '@supabase/supabase-js';
import {
  ApiError,
  createDriveTokenManager,
  deleteCachedSubtitleById,
  extractCachedSubtitleId,
  fetchAllCachedSubtitlesMeta,
  fetchAllRows,
  fetchCachedSubtitleContent,
  fetchCachedSubtitlesForMovie,
  fetchLibraryData,
  isOnlineSubtitleId,
  MOVIE_SELECT_COLUMNS,
  PROGRESS_SELECT_COLUMNS,
  runStartup,
  SERIES_SELECT_COLUMNS,
  SUBTITLE_SEARCH_LANGUAGES,
  type LibraryData,
} from '../shared/api-core';
import { buildLocalSubtitleFilename } from '../shared/playback';
import type {
  AudioTrackOption,
  DriveToken,
  Movie,
  OnlineSubtitleCandidate,
  OnlineSubtitleDownloadResult,
  OnlineSubtitleSearchResult,
  Progress,
  SeriesMeta,
  SubtitleTrack,
} from '../shared/types';

export {
  ApiError,
  extractCachedSubtitleId,
  fetchAllCachedSubtitlesMeta,
  fetchAllRows,
  fetchLibraryData,
  isOnlineSubtitleId,
  MOVIE_SELECT_COLUMNS,
  PROGRESS_SELECT_COLUMNS,
  runStartup,
  SERIES_SELECT_COLUMNS,
  SUBTITLE_SEARCH_LANGUAGES,
  type AudioTrackOption,
  type DriveToken,
  type LibraryData,
  type Movie,
  type OnlineSubtitleCandidate,
  type OnlineSubtitleDownloadResult,
  type OnlineSubtitleSearchResult,
  type Progress,
  type SeriesMeta,
  type SubtitleTrack,
};

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);

type MediaAction =
  | 'token'
  | 'sync'
  | 'subtitles_search'
  | 'subtitles_download'
  | 'subtitles_auto';

async function media<T>(action: MediaAction, extra?: Record<string, unknown>): Promise<T> {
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

export const syncLibrary = (options?: { refreshMetadata?: boolean }) =>
  media<{ count: number }>(
    'sync',
    options?.refreshMetadata ? { refreshMetadata: true } : undefined,
  );

export function fetchCachedSubtitles(driveFileId: string): Promise<SubtitleTrack[]> {
  return fetchCachedSubtitlesForMovie(supabase, driveFileId);
}

export function fetchAllCachedSubtitles(): Promise<Record<string, SubtitleTrack[]>> {
  return fetchAllCachedSubtitlesMeta(supabase);
}

export function fetchCachedSubtitleText(cacheId: string): Promise<string | null> {
  return fetchCachedSubtitleContent(supabase, cacheId);
}

export function deleteCachedSubtitle(cacheId: string): Promise<void> {
  return deleteCachedSubtitleById(supabase, cacheId);
}

async function fetchMovieFileName(driveFileId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('movies')
    .select('name')
    .eq('drive_file_id', driveFileId)
    .maybeSingle();
  if (error || typeof data?.name !== 'string') return null;
  return data.name.trim() || null;
}

export async function saveCachedSubtitleLocally(
  movie: Pick<Movie, 'drive_file_id' | 'name' | 'title' | 'year'>,
  track: SubtitleTrack,
  existingContent?: string | null,
): Promise<string> {
  const cacheId = track.cacheId ?? extractCachedSubtitleId(track.id);
  if (!cacheId) throw new Error('Subtitle is not cached.');

  const [content, driveFileName] = await Promise.all([
    existingContent ? Promise.resolve(existingContent) : fetchCachedSubtitleText(cacheId),
    movie.name ? Promise.resolve(movie.name) : fetchMovieFileName(movie.drive_file_id),
  ]);
  if (!content) throw new Error('Cached subtitle content is unavailable.');

  const filename = buildLocalSubtitleFilename(movie, track, content, driveFileName);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function searchOnlineSubtitles(
  driveFileId: string,
  options?: { lang?: string; query?: string },
): Promise<OnlineSubtitleSearchResult> {
  return media<OnlineSubtitleSearchResult>('subtitles_search', {
    driveFileId,
    lang: options?.lang || 'en',
    ...(options?.query?.trim() ? { query: options.query.trim() } : {}),
  });
}

export function downloadOnlineSubtitle(
  driveFileId: string,
  candidate: OnlineSubtitleCandidate,
): Promise<OnlineSubtitleDownloadResult> {
  return media<OnlineSubtitleDownloadResult>('subtitles_download', {
    driveFileId,
    provider: candidate.provider,
    providerSubId: candidate.providerSubId,
    downloadUrl: candidate.downloadUrl,
    lang: candidate.lang,
    hi: candidate.hi,
    releaseName: candidate.releaseName,
  });
}

export function autoFetchOnlineSubtitle(
  driveFileId: string,
  lang = 'en',
): Promise<OnlineSubtitleDownloadResult> {
  return media<OnlineSubtitleDownloadResult>('subtitles_auto', {
    driveFileId,
    lang,
  });
}

const tokenManager = createDriveTokenManager((force) =>
  media<{ accessToken: string; expiresAt: number; isAdmin?: boolean }>(
    'token',
    force ? { force: true } : undefined,
  ),
);

let authAccessToken: string | null = null;

export function setAuthToken(accessToken: string | null) {
  authAccessToken = accessToken;
}

export function getDriveToken(force = false, failedToken?: string) {
  return tokenManager.getDriveToken(force, failedToken);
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
  tokenManager.clear();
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
