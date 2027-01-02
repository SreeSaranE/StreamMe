import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { Image, type ImageSource } from 'expo-image';
import {
  ApiError,
  createDriveTokenManager,
  deleteCachedSubtitleById,
  driveMediaUrl,
  fetchCachedSubtitleContent,
  fetchCachedSubtitlesForMovie,
  fetchLibraryData,
  type LibraryData,
} from '@shared/api-core';
import type {
  DriveToken,
  Movie,
  OnlineSubtitleCandidate,
  OnlineSubtitleDownloadResult,
  OnlineSubtitleSearchResult,
  Progress,
  SubtitleTrack,
} from '@shared/types';
import { clearAllDownloadsOnDisk, clearPendingDeletes, clearPendingProgress } from './downloads';
import { supabase } from './supabase';

export { ApiError, driveMediaUrl, type DriveToken, type LibraryData };

const NETWORK_ERROR_PATTERN =
  /failed to send a request to the edge function|network request failed|failed to fetch|load failed|networkerror|internet connection appears to be offline|timed out|abort/i;

export function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) return false;
  if (err instanceof FunctionsFetchError) return true;
  if (typeof err === 'object' && err !== null && 'name' in err && err.name === 'FunctionsFetchError') {
    return true;
  }
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string'
        ? err.message
        : '';
  return NETWORK_ERROR_PATTERN.test(message);
}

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

const tokenManager = createDriveTokenManager((force) =>
  media<{ accessToken: string; expiresAt: number }>('token', force ? { force: true } : undefined),
);

export function getDriveToken(force = false, failedToken?: string): Promise<DriveToken> {
  return tokenManager.getDriveToken(force, failedToken);
}

export function syncLibrary(options?: { refreshMetadata?: boolean }) {
  return media<{ count: number }>(
    'sync',
    options?.refreshMetadata ? { refreshMetadata: true } : undefined,
  );
}

export function fetchLibrary(): Promise<LibraryData> {
  return fetchLibraryData(supabase);
}

export function fetchCachedSubtitles(driveFileId: string): Promise<SubtitleTrack[]> {
  return fetchCachedSubtitlesForMovie(supabase, driveFileId);
}

export function fetchCachedSubtitleText(cacheId: string): Promise<string | null> {
  return fetchCachedSubtitleContent(supabase, cacheId);
}

export function deleteCachedSubtitle(cacheId: string): Promise<void> {
  return deleteCachedSubtitleById(supabase, cacheId);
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

function toError(error: { message?: string } | Error, fallback: string): Error {
  if (error instanceof Error) return error;
  return new Error(error.message || fallback);
}

export async function saveProgress(row: Progress): Promise<void> {
  const { error } = await supabase
    .from('watch_progress')
    .upsert(row, { onConflict: 'user_id,drive_file_id' });
  if (error) {
    throw toError(error, 'Failed to save progress');
  }
}

export async function deleteProgress(driveFileId: string): Promise<void> {
  const { error } = await supabase
    .from('watch_progress')
    .delete()
    .eq('drive_file_id', driveFileId);
  if (error) {
    throw toError(error, 'Failed to clear progress');
  }
}

export async function deleteProgressGroup(ids: string[]): Promise<void> {
  if (!ids.length) return;
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200);
    const { error } = await supabase
      .from('watch_progress')
      .delete()
      .in('drive_file_id', batch);
    if (error) {
      throw toError(error, 'Failed to clear progress');
    }
  }
}

export async function setFavorite(driveFileId: string, adding: boolean): Promise<void> {
  const { error } = adding
    ? await supabase.from('favorites').insert({ drive_file_id: driveFileId })
    : await supabase.from('favorites').delete().eq('drive_file_id', driveFileId);
  if (error) {
    throw toError(error, 'Failed to update My List');
  }
}

export async function setFavoriteGroup(ids: string[], adding: boolean): Promise<void> {
  if (!ids.length) return;
  if (adding) {
    for (let i = 0; i < ids.length; i += 500) {
      const batch = ids.slice(i, i + 500).map((drive_file_id) => ({ drive_file_id }));
      const { error } = await supabase
        .from('favorites')
        .upsert(batch, { onConflict: 'user_id,drive_file_id', ignoreDuplicates: true });
      if (error) throw toError(error, 'Failed to update My List');
    }
    return;
  }

  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200);
    const { error } = await supabase.from('favorites').delete().in('drive_file_id', batch);
    if (error) throw toError(error, 'Failed to update My List');
  }
}

export function buildDriveImageSource(
  movie: Movie,
  driveToken: DriveToken | null,
): ImageSource | null {
  if (movie.poster_file_id && movie.poster_mime_type && driveToken?.value) {
    return {
      uri: driveMediaUrl(movie.poster_file_id),
      headers: { Authorization: `Bearer ${driveToken.value}` },
    };
  }
  const externalUrl = movie.poster_url || movie.series_poster_url;
  return externalUrl ? { uri: externalUrl } : null;
}

export async function signOutMobile(): Promise<void> {
  tokenManager.clear();
  await Promise.allSettled([
    Image.clearMemoryCache(),
    Image.clearDiskCache(),
    clearAllDownloadsOnDisk(),
    clearPendingProgress(),
    clearPendingDeletes(),
  ]);
  await supabase.auth.signOut();
}
