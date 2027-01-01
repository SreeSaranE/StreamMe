import { hydrateSeriesMetadata } from './catalog';
import type {
  CachedSubtitleRow,
  DriveToken,
  Movie,
  Progress,
  SeriesMeta,
  SubtitleTrack,
} from './types';

export const MOVIE_SELECT_COLUMNS =
  'drive_file_id, title, year, folder, mime_type, size, duration_seconds, poster_file_id, poster_mime_type, poster_url, overview, subtitles, audio_tracks, kind, collection_name, series_name, season, episode, episode_title, added_at, synced_at';

export const PROGRESS_SELECT_COLUMNS =
  'drive_file_id, position_seconds, duration_seconds, completed, updated_at';

export const SERIES_SELECT_COLUMNS = 'series_key, poster_url, overview';

const CACHED_SUBTITLE_META_COLUMNS =
  'id, drive_file_id, lang, label, provider, provider_sub_id, release_name, created_at';

const ONLINE_SUBTITLE_ID_PREFIX = 'online:';

export const SUBTITLE_SEARCH_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'HI' },
  { code: 'ta', label: 'TA' },
  { code: 'te', label: 'TE' },
  { code: 'ml', label: 'ML' },
  { code: 'es', label: 'ES' },
  { code: 'fr', label: 'FR' },
  { code: 'ja', label: 'JA' },
  { code: 'ko', label: 'KO' },
];

export function isOnlineSubtitleId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(ONLINE_SUBTITLE_ID_PREFIX);
}

export function extractCachedSubtitleId(trackId: string): string | null {
  if (!isOnlineSubtitleId(trackId)) return null;
  const raw = trackId.slice(ONLINE_SUBTITLE_ID_PREFIX.length).trim();
  return raw || null;
}

export function cachedRowToSubtitleTrack(row: CachedSubtitleRow): SubtitleTrack {
  return {
    id: `${ONLINE_SUBTITLE_ID_PREFIX}${row.id}`,
    cacheId: row.id,
    lang: row.lang,
    label: row.label,
    source: 'online',
    provider: row.provider,
    releaseName: row.release_name ?? null,
  };
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === '42P01' || code === 'PGRST205';
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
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

export function driveMediaUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
}

export function createDriveTokenManager(
  fetchToken: (force: boolean) => Promise<{
    accessToken: string;
    expiresAt: number;
    isAdmin?: boolean;
  }>,
) {
  let token: DriveToken | null = null;
  let pending: Promise<DriveToken> | null = null;
  let pendingForced: Promise<DriveToken> | null = null;

  const isFresh = (t: DriveToken | null): t is DriveToken =>
    Boolean(t && t.expiresAt - Date.now() > 5 * 60_000);

  const toToken = (t: { accessToken: string; expiresAt: number; isAdmin?: boolean }): DriveToken =>
    typeof t.isAdmin === 'boolean'
      ? { value: t.accessToken, expiresAt: t.expiresAt, isAdmin: t.isAdmin }
      : { value: t.accessToken, expiresAt: t.expiresAt };

  return {
    async getDriveToken(force = false, failedToken?: string): Promise<DriveToken> {
      if (force) {
        if (failedToken && isFresh(token) && token.value !== failedToken) {
          return token;
        }
        if (!pendingForced) {
          if (!failedToken || token?.value === failedToken) token = null;
          pendingForced = fetchToken(true)
            .then((t) => (token = toToken(t)))
            .finally(() => (pendingForced = null));
        }
        return pendingForced;
      }

      if (pendingForced) return pendingForced;
      if (isFresh(token)) return token;
      pending ??= fetchToken(false)
        .then((t) => (token = toToken(t)))
        .finally(() => (pending = null));
      return pending;
    },
    clear() {
      token = null;
      pending = null;
      pendingForced = null;
    },
  };
}

interface LibraryQueryClient {
  from(table: string): {
    select(columns: string): any;
  };
}

export interface LibraryData {
  movies: Movie[];
  progress: Record<string, Progress>;
  favorites: Set<string>;
}

export async function fetchLibraryData(client: LibraryQueryClient): Promise<LibraryData> {
  const [movieRows, progressRows, favoriteRows, seriesRows] = await Promise.all([
    fetchAllRows<Movie>((from, to) =>
      client
        .from('movies')
        .select(MOVIE_SELECT_COLUMNS)
        .eq('available', true)
        .order('title')
        .order('drive_file_id')
        .range(from, to),
    ),
    fetchAllRows<Progress>((from, to) =>
      client
        .from('watch_progress')
        .select(PROGRESS_SELECT_COLUMNS)
        .order('drive_file_id')
        .range(from, to),
    ),
    fetchAllRows<{ drive_file_id: string }>((from, to) =>
      client
        .from('favorites')
        .select('drive_file_id')
        .order('drive_file_id')
        .range(from, to),
    ),
    fetchAllRows<SeriesMeta>((from, to) =>
      client
        .from('series')
        .select(SERIES_SELECT_COLUMNS)
        .order('series_key')
        .range(from, to),
    ),
  ]);

  return {
    movies: hydrateSeriesMetadata(movieRows, seriesRows),
    progress: Object.fromEntries(progressRows.map((r) => [r.drive_file_id, r])),
    favorites: new Set(favoriteRows.map((r) => r.drive_file_id)),
  };
}

interface SubtitleQueryClient {
  from(table: string): {
    select(columns: string): any;
    delete(): any;
  };
}

export async function fetchCachedSubtitlesForMovie(
  client: SubtitleQueryClient,
  driveFileId: string,
): Promise<SubtitleTrack[]> {
  const { data, error } = await client
    .from('cached_subtitles')
    .select(CACHED_SUBTITLE_META_COLUMNS)
    .eq('drive_file_id', driveFileId)
    .order('created_at', { ascending: false });
  if (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  const rows = (data ?? []) as CachedSubtitleRow[];
  return rows.map(cachedRowToSubtitleTrack);
}

export async function fetchCachedSubtitleContent(
  client: SubtitleQueryClient,
  cacheId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('cached_subtitles')
    .select('content')
    .eq('id', cacheId)
    .maybeSingle();
  if (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
  return typeof data?.content === 'string' ? data.content : null;
}

export async function fetchAllCachedSubtitlesMeta(
  client: LibraryQueryClient,
): Promise<Record<string, SubtitleTrack[]>> {
  let rows: CachedSubtitleRow[];
  try {
    rows = await fetchAllRows<CachedSubtitleRow>((from, to) =>
      client
        .from('cached_subtitles')
        .select(CACHED_SUBTITLE_META_COLUMNS)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to),
    );
  } catch (error) {
    if (isMissingTableError(error)) return {};
    throw error;
  }

  const grouped: Record<string, SubtitleTrack[]> = {};
  for (const row of rows) {
    (grouped[row.drive_file_id] ??= []).push(cachedRowToSubtitleTrack(row));
  }
  return grouped;
}

export async function deleteCachedSubtitleById(
  client: SubtitleQueryClient,
  cacheId: string,
): Promise<void> {
  const { error } = await client.from('cached_subtitles').delete().eq('id', cacheId);
  if (error) {
    throw error;
  }
}
