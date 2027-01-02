// The only server code. Holds the Google service account key and:
//   token - gives an allowed user a short-lived, read-only Drive token
//   sync  - scans the shared "media" folder into the movies table
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  buildMoviesFromFlatDriveList,
  buildTmdbRequest,
  chunkRows,
  type ComparableMovieRow,
  type DriveFile,
  fetchAllRows,
  getMissingAvailableIds,
  hasMovieChanged,
  hasSeriesChanged,
  normalizeSeriesKey,
  pickTmdbMatch,
  shouldLookupTmdbMovie,
  shouldLookupTmdbSeries,
  type TmdbMovieResult,
  UPSERT_BATCH_SIZE,
} from './library.ts';
import {
  buildOpenSubtitlesDownloadRequest,
  buildOpenSubtitlesSearchRequest,
  buildSubdlSearchRequest,
  extractAndValidateSubtitleText,
  formatOnlineSubtitleLabel,
  normalizeSubdlDownloadUrl,
  normalizeSubtitleLang,
  parseOpenSubtitlesSearchResponse,
  parseSubdlSearchResponse,
  rankSubtitleCandidates,
  type OnlineSubtitleCandidate,
  type SubtitleProvider,
  type SubtitleSearchTarget,
} from './subtitles.ts';

const MAX_TMDB_PER_SYNC = 60;
const TMDB_BATCH_SIZE = 5;
const MIN_FORCE_REFRESH_MS = 10_000;
const OPENSUBTITLES_JWT_TTL_MS = 20 * 60 * 60_000;
const OPENSUBTITLES_USER_AGENT = 'StreamMe v1.0.0';
const SUBTITLE_CACHE_COLUMNS =
  'id, drive_file_id, lang, label, provider, provider_sub_id, release_name, content, created_at';

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface CachedSubtitleDbRow {
  id: string;
  drive_file_id: string;
  lang: string;
  label: string;
  provider: SubtitleProvider;
  provider_sub_id: string;
  release_name: string | null;
  content: string;
  created_at: string;
}

const env = (k: string) => Deno.env.get(k) ?? '';
const secretKey = env('SUPABASE_SECRET_KEYS')
  ? JSON.parse(env('SUPABASE_SECRET_KEYS')).default
  : env('SUPABASE_SERVICE_ROLE_KEY');
const db = createClient(env('SUPABASE_URL'), secretKey, { auth: { persistSession: false } });

let cached: { accessToken: string; expiresAt: number; fetchedAt: number } | null = null;
let pendingToken: Promise<{ accessToken: string; expiresAt: number }> | null = null;
let cachedOsJwt: { token: string; expiresAt: number } | null = null;
let pendingOsJwt: Promise<string | null> | null = null;

const b64url = (data: Uint8Array | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function driveToken(force = false): Promise<{ accessToken: string; expiresAt: number }> {
  const nowMs = Date.now();
  if (cached && !force && cached.expiresAt - nowMs > 10 * 60_000) {
    return { accessToken: cached.accessToken, expiresAt: cached.expiresAt };
  }
  if (cached && force && nowMs - cached.fetchedAt < MIN_FORCE_REFRESH_MS) {
    return { accessToken: cached.accessToken, expiresAt: cached.expiresAt };
  }
  if (pendingToken) return pendingToken;

  pendingToken = (async () => {
    const sa = JSON.parse(env('GOOGLE_SERVICE_ACCOUNT'));
    const der = Uint8Array.from(
      atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')),
      (c) => c.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey(
      'pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
    );
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/drive.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }))}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${b64url(new Uint8Array(sig))}`,
      }),
    });
    if (!res.ok) throw new Error(`Google token request failed: ${await res.text()}`);
    const body = await res.json();
    const fetchedAt = Date.now();
    cached = { accessToken: body.access_token, expiresAt: fetchedAt + body.expires_in * 1000, fetchedAt };
    return { accessToken: cached.accessToken, expiresAt: cached.expiresAt };
  })().finally(() => {
    pendingToken = null;
  });

  return pendingToken;
}

async function list(q: string, token: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q,
      pageSize: '1000',
      fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,videoMediaMetadata(durationMillis))',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      ...(pageToken && { pageToken }),
    });
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Drive list failed: ${await res.text()}`);
    const body = await res.json();
    files.push(...body.files);
    pageToken = body.nextPageToken ?? '';
  } while (pageToken);
  return files;
}

async function fetchTmdb(
  title: string,
  year: number | null,
  token: string,
  kind: 'movie' | 'tv' = 'movie',
): Promise<{ tmdb_id: number | null; poster_url: string | null; overview: string | null } | null> {
  const query = async (y: number | null): Promise<TmdbMovieResult[] | null> => {
    try {
      const { url, headers } = buildTmdbRequest(title, y, token, kind);
      const res = await fetch(url, { headers });
      if (!res.ok) {
        console.error(`TMDB ${kind} search failed (${res.status}) for "${title}":`, await res.text());
        return null;
      }
      const body = await res.json();
      return Array.isArray(body.results) ? body.results : [];
    } catch (err) {
      console.error(`TMDB ${kind} search error for "${title}":`, err);
      return null;
    }
  };

  let results = await query(year);
  if (results === null) return null;
  if (year !== null && results.length === 0) {
    results = await query(null);
    if (results === null) return null;
  }
  return pickTmdbMatch(results, year);
}

async function sync(refreshMetadata = false) {
  const { accessToken } = await driveToken();
  const allFiles = await list('trashed = false', accessToken);
  const rows = buildMoviesFromFlatDriveList(allFiles, env('DRIVE_FOLDER_ID').trim() || undefined);
  const tmdbToken = (env('TMDB_TOKEN') || env('TMDB_API_KEY')).trim();
  if (refreshMetadata && !tmdbToken) {
    throw new Error('TMDB metadata refresh requires TMDB_TOKEN to be configured.');
  }

  // Written only after the whole scan succeeded. Missing files are hidden, not
  // deleted, so history and favorites survive.
  const syncedAt = new Date().toISOString();
  if (rows.length) {
    const [prevRows, prevSeriesRows] = await Promise.all([
      fetchAllRows<ComparableMovieRow>((from, to) =>
        db
          .from('movies')
          .select(
            'drive_file_id, name, title, year, folder, mime_type, size, duration_seconds, poster_file_id, poster_mime_type, modified_time, available, poster_url, overview, tmdb_id, tmdb_checked, subtitles, audio_tracks, kind, collection_name, series_name, season, episode, episode_title',
          )
          .order('drive_file_id')
          .range(from, to),
      ),
      fetchAllRows<{
        series_key: string;
        name: string;
        poster_url: string | null;
        overview: string | null;
        tmdb_id: number | null;
        tmdb_checked: boolean;
      }>((from, to) =>
        db
          .from('series')
          .select('series_key, name, poster_url, overview, tmdb_id, tmdb_checked')
          .order('series_key')
          .range(from, to),
      ),
    ]);

    const existing = new Map(prevRows.map((r) => [r.drive_file_id, r]));
    const existingSeries = new Map(prevSeriesRows.map((s) => [s.series_key, s]));

    const enriched = rows.map((r) => {
      const prev = existing.get(r.drive_file_id);
      return {
        ...r,
        poster_url: prev?.poster_url ?? null,
        overview: prev?.overview ?? null,
        tmdb_id: prev?.tmdb_id ?? null,
        tmdb_checked:
          r.kind === 'movie'
            ? (refreshMetadata ? false : Boolean(prev?.tmdb_checked))
            : Boolean(prev?.tmdb_checked),
        available: true,
        synced_at: syncedAt,
      };
    });

    const scannedSeries = new Map<
      string,
      {
        series_key: string;
        name: string;
        year: number | null;
        poster_url: string | null;
        overview: string | null;
        tmdb_id: number | null;
        tmdb_checked: boolean;
        synced_at: string;
      }
    >();
    for (const row of enriched) {
      if (row.kind !== 'episode' || !row.series_name?.trim()) continue;
      const name = row.series_name.trim();
      const key = normalizeSeriesKey(name);
      const existingEntry = scannedSeries.get(key);
      if (existingEntry) {
        if (existingEntry.year === null && row.year !== null) {
          existingEntry.year = row.year;
        }
        continue;
      }
      const cachedSeries = existingSeries.get(key);
      scannedSeries.set(key, {
        series_key: key,
        name,
        year: row.year,
        poster_url: cachedSeries?.poster_url ?? null,
        overview: cachedSeries?.overview ?? null,
        tmdb_id: cachedSeries?.tmdb_id ?? null,
        tmdb_checked: refreshMetadata ? false : Boolean(cachedSeries?.tmdb_checked),
        synced_at: syncedAt,
      });
    }

    if (tmdbToken) {
      const pendingMovies = enriched
        .filter((r) => {
          if (r.kind !== 'movie') return false;
          return shouldLookupTmdbMovie(existing.get(r.drive_file_id), r, refreshMetadata);
        })
        .slice(0, MAX_TMDB_PER_SYNC);

      for (let i = 0; i < pendingMovies.length; i += TMDB_BATCH_SIZE) {
        const batch = pendingMovies.slice(i, i + TMDB_BATCH_SIZE);
        await Promise.all(
          batch.map(async (row) => {
            const match = await fetchTmdb(row.title, row.year, tmdbToken, 'movie');
            if (!match) return;
            row.tmdb_id = match.tmdb_id;
            row.poster_url = match.poster_url;
            row.overview = match.overview;
            row.tmdb_checked = true;
          }),
        );
      }

      const remainingBudget = Math.max(0, MAX_TMDB_PER_SYNC - pendingMovies.length);
      const pendingSeries = [...scannedSeries.values()]
        .filter((s) => shouldLookupTmdbSeries(s.series_key, existingSeries, refreshMetadata))
        .slice(0, remainingBudget);

      for (let i = 0; i < pendingSeries.length; i += TMDB_BATCH_SIZE) {
        const batch = pendingSeries.slice(i, i + TMDB_BATCH_SIZE);
        await Promise.all(
          batch.map(async (entry) => {
            const match = await fetchTmdb(entry.name, entry.year, tmdbToken, 'tv');
            if (!match) return;
            entry.tmdb_id = match.tmdb_id;
            entry.poster_url = match.poster_url;
            entry.overview = match.overview;
            entry.tmdb_checked = true;
          }),
        );
      }
    }

    const seriesRows = [...scannedSeries.values()].map(
      ({ series_key, name, poster_url, overview, tmdb_id, tmdb_checked, synced_at }) => ({
        series_key,
        name,
        poster_url,
        overview,
        tmdb_id,
        tmdb_checked,
        synced_at,
      }),
    );
    const changedSeries = seriesRows.filter((s) =>
      hasSeriesChanged(existingSeries.get(s.series_key), s),
    );
    for (const batch of chunkRows(changedSeries, UPSERT_BATCH_SIZE)) {
      const { error } = await db.from('series').upsert(batch, { onConflict: 'series_key' });
      if (error) throw error;
    }

    const changedMovies = enriched.filter((m) =>
      hasMovieChanged(existing.get(m.drive_file_id), m),
    );
    for (const batch of chunkRows(changedMovies, UPSERT_BATCH_SIZE)) {
      const { error } = await db.from('movies').upsert(batch);
      if (error) throw error;
    }
    if (changedMovies.length === 0) {
      const { error } = await db
        .from('movies')
        .update({ synced_at: syncedAt })
        .eq('drive_file_id', rows[0].drive_file_id);
      if (error) throw error;
    }

    const scannedIds = new Set(rows.map((r) => r.drive_file_id));
    const missingIds = getMissingAvailableIds(prevRows, scannedIds);
    for (const batch of chunkRows(missingIds, 200)) {
      const { error } = await db
        .from('movies')
        .update({ available: false })
        .in('drive_file_id', batch);
      if (error) throw error;
    }
  } else {
    const { error } = await db
      .from('movies')
      .update({ available: false })
      .eq('available', true)
      .lt('synced_at', syncedAt);
    if (error) throw error;
  }
  return rows.length;
}

async function getOpenSubtitlesJwt(apiKey: string): Promise<string | null> {
  const username = env('OPENSUBTITLES_USERNAME').trim();
  const password = env('OPENSUBTITLES_PASSWORD').trim();
  if (!username || !password) return null;

  if (cachedOsJwt && cachedOsJwt.expiresAt > Date.now()) {
    return cachedOsJwt.token;
  }
  if (pendingOsJwt) return pendingOsJwt;

  const userAgent = env('OPENSUBTITLES_USER_AGENT').trim() || OPENSUBTITLES_USER_AGENT;
  pendingOsJwt = (async () => {
    try {
      const res = await fetch('https://api.opensubtitles.com/api/v1/login', {
        method: 'POST',
        headers: {
          'Api-Key': apiKey,
          'User-Agent': userAgent,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        console.error(`OpenSubtitles login failed (${res.status}):`, await res.text());
        return null;
      }
      const body = await res.json();
      const token = typeof body?.token === 'string' ? body.token : '';
      if (!token) return null;
      cachedOsJwt = { token, expiresAt: Date.now() + OPENSUBTITLES_JWT_TTL_MS };
      return token;
    } catch (err) {
      console.error('OpenSubtitles login error:', err);
      return null;
    }
  })().finally(() => {
    pendingOsJwt = null;
  });

  return pendingOsJwt;
}

function rowToOnlineTrack(row: CachedSubtitleDbRow) {
  return {
    id: `online:${row.id}`,
    cacheId: row.id,
    lang: row.lang,
    label: row.label,
    source: 'online' as const,
    provider: row.provider,
    releaseName: row.release_name ?? null,
  };
}

const MAX_SUBTITLE_DOWNLOAD_BYTES = 10 * 1024 * 1024; // 10 MB hard cap

async function readResponseBytesWithLimit(
  res: Response,
  maxBytes = MAX_SUBTITLE_DOWNLOAD_BYTES,
): Promise<Uint8Array> {
  const lenHeader = res.headers.get('content-length');
  if (lenHeader) {
    const expected = Number(lenHeader);
    if (Number.isFinite(expected) && expected > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new HttpError('Subtitle file exceeds maximum allowed size.', 422);
    }
  }

  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new HttpError('Subtitle file exceeds maximum allowed size.', 422);
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError('Subtitle file exceeds maximum allowed size.', 422);
    }
    chunks.push(value);
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

async function loadSubtitleTarget(
  driveFileId: string,
  lang?: string | null,
  queryOverride?: string | null,
): Promise<SubtitleSearchTarget> {
  if (!driveFileId.trim()) {
    throw new HttpError('driveFileId is required', 400);
  }
  const { data: movie, error } = await db
    .from('movies')
    .select('drive_file_id, name, title, year, kind, series_name, season, episode, tmdb_id')
    .eq('drive_file_id', driveFileId)
    .maybeSingle();
  if (error) throw error;
  if (!movie) {
    throw new HttpError('Video not found', 404);
  }

  let tmdbId: number | null = typeof movie.tmdb_id === 'number' ? movie.tmdb_id : null;
  const isEpisode = movie.kind === 'episode';
  const isStandaloneExtra = isEpisode && movie.season === 0 && movie.episode == null;

  if (isStandaloneExtra) {
    return {
      kind: 'movie',
      title: movie.title,
      fileName: movie.name ?? null,
      year: typeof movie.year === 'number' ? movie.year : null,
      tmdbId,
      season: null,
      episode: null,
      lang: normalizeSubtitleLang(lang, 'en'),
      queryOverride: queryOverride?.trim() || null,
    };
  }

  if (isEpisode && !tmdbId && movie.series_name?.trim()) {
    const { data: seriesRow } = await db
      .from('series')
      .select('tmdb_id')
      .eq('series_key', normalizeSeriesKey(movie.series_name))
      .maybeSingle();
    if (typeof seriesRow?.tmdb_id === 'number') {
      tmdbId = seriesRow.tmdb_id;
    }
  }

  return {
    kind: isEpisode ? 'episode' : 'movie',
    title: (isEpisode && movie.series_name?.trim()) ? movie.series_name.trim() : movie.title,
    fileName: movie.name ?? null,
    year: typeof movie.year === 'number' ? movie.year : null,
    tmdbId,
    season: typeof movie.season === 'number' ? movie.season : null,
    episode: typeof movie.episode === 'number' ? movie.episode : null,
    lang: normalizeSubtitleLang(lang, 'en'),
    queryOverride: queryOverride?.trim() || null,
  };
}

async function searchOnlineProviders(
  target: SubtitleSearchTarget,
  options?: { fallbackOnly?: boolean },
): Promise<{ configured: boolean; candidates: OnlineSubtitleCandidate[] }> {
  const subdlKey = env('SUBDL_API_KEY').trim();
  const osKey = env('OPENSUBTITLES_API_KEY').trim();
  const osUserAgent = env('OPENSUBTITLES_USER_AGENT').trim() || OPENSUBTITLES_USER_AGENT;

  if (!subdlKey && !osKey) {
    return { configured: false, candidates: [] };
  }

  const runSearch = async (t: SubtitleSearchTarget): Promise<OnlineSubtitleCandidate[]> => {
    const all: OnlineSubtitleCandidate[] = [];
    let attempted = 0;
    let quotaHits = 0;

    if (subdlKey) {
      attempted += 1;
      try {
        const req = buildSubdlSearchRequest(t, subdlKey);
        const res = await fetch(req.url, { headers: req.headers });
        if (res.status === 403 || res.status === 429) {
          quotaHits += 1;
          console.warn(`SubDL search quota/auth status (${res.status})`);
        } else if (res.ok) {
          const body = await res.json();
          all.push(...parseSubdlSearchResponse(body, t.lang ?? 'en'));
        } else {
          console.error(`SubDL search failed (${res.status}):`, await res.text());
        }
      } catch (err) {
        console.error('SubDL search error:', err);
      }
    }

    const shouldQueryOs = Boolean(osKey) && (!options?.fallbackOnly || all.length === 0);
    if (shouldQueryOs) {
      attempted += 1;
      try {
        const req = buildOpenSubtitlesSearchRequest(t, osKey, osUserAgent);
        const res = await fetch(req.url, { headers: req.headers });
        if (res.status === 403 || res.status === 429) {
          quotaHits += 1;
          console.warn(`OpenSubtitles search quota/auth status (${res.status})`);
        } else if (res.ok) {
          const body = await res.json();
          all.push(...parseOpenSubtitlesSearchResponse(body, t.lang ?? 'en'));
        } else {
          console.error(`OpenSubtitles search failed (${res.status}):`, await res.text());
        }
      } catch (err) {
        console.error('OpenSubtitles search error:', err);
      }
    }

    if (all.length === 0 && attempted > 0 && quotaHits === attempted) {
      throw new HttpError('Daily subtitle provider quota exceeded. Try again tomorrow.', 429);
    }

    return rankSubtitleCandidates(all, t).slice(0, 20);
  };

  let candidates = await runSearch(target);
  if (candidates.length === 0 && target.tmdbId && !target.queryOverride) {
    candidates = await runSearch({ ...target, tmdbId: null });
  }

  return { configured: true, candidates };
}

async function downloadAndCacheSubtitle(params: {
  driveFileId: string;
  provider: SubtitleProvider;
  providerSubId: string;
  downloadUrl?: string | null;
  lang?: string | null;
  hi?: boolean;
  releaseName?: string | null;
}): Promise<{ track: ReturnType<typeof rowToOnlineTrack>; content: string; cached: boolean }> {
  const driveFileId = params.driveFileId.trim();
  const provider = params.provider;
  const providerSubId = params.providerSubId.trim();
  if (!driveFileId || !providerSubId || (provider !== 'subdl' && provider !== 'opensubtitles')) {
    throw new HttpError('Invalid subtitle download request', 400);
  }

  const { data: existing, error: existingErr } = await db
    .from('cached_subtitles')
    .select(SUBTITLE_CACHE_COLUMNS)
    .eq('drive_file_id', driveFileId)
    .eq('provider', provider)
    .eq('provider_sub_id', providerSubId)
    .maybeSingle();
  if (existingErr) throw existingErr;
  if (existing) {
    return {
      track: rowToOnlineTrack(existing as CachedSubtitleDbRow),
      content: existing.content,
      cached: true,
    };
  }

  const { data: movie, error: movieErr } = await db
    .from('movies')
    .select('drive_file_id, season, episode')
    .eq('drive_file_id', driveFileId)
    .maybeSingle();
  if (movieErr) throw movieErr;
  if (!movie) {
    throw new HttpError('Video not found', 404);
  }

  let rawBytes: Uint8Array;
  if (provider === 'subdl') {
    const subdlKey = env('SUBDL_API_KEY').trim();
    if (!subdlKey) {
      throw new HttpError('SubDL API key is not configured.', 501);
    }
    const safeUrl = normalizeSubdlDownloadUrl(params.downloadUrl);
    if (!safeUrl) {
      throw new HttpError('Invalid SubDL download URL.', 400);
    }
    const res = await fetch(safeUrl, { headers: { 'x-api-key': subdlKey } });
    if (res.status === 403 || res.status === 429) {
      throw new HttpError('Daily subtitle download quota exceeded. Try again tomorrow.', 429);
    }
    if (!res.ok) {
      throw new HttpError(`SubDL download failed (${res.status}).`, 502);
    }
    rawBytes = await readResponseBytesWithLimit(res);
  } else {
    const osKey = env('OPENSUBTITLES_API_KEY').trim();
    if (!osKey) {
      throw new HttpError('OpenSubtitles API key is not configured.', 501);
    }
    const osFileId = Number(providerSubId);
    if (!Number.isInteger(osFileId) || osFileId <= 0) {
      throw new HttpError('Invalid OpenSubtitles file_id', 400);
    }
    const userAgent = env('OPENSUBTITLES_USER_AGENT').trim() || OPENSUBTITLES_USER_AGENT;
    const jwt = await getOpenSubtitlesJwt(osKey);
    const dlReq = buildOpenSubtitlesDownloadRequest(osFileId, osKey, jwt, userAgent);
    const metaRes = await fetch(dlReq.url, {
      method: dlReq.method,
      headers: dlReq.headers,
      body: dlReq.body,
    });
    if (metaRes.status === 406 || metaRes.status === 429) {
      throw new HttpError('Daily subtitle download quota exceeded. Try again tomorrow.', 429);
    }
    if (!metaRes.ok) {
      throw new HttpError(`OpenSubtitles download failed (${metaRes.status}).`, 502);
    }
    const metaBody = await metaRes.json();
    const link = typeof metaBody?.link === 'string' ? metaBody.link.trim() : '';
    if (!link.startsWith('https://')) {
      throw new HttpError('OpenSubtitles did not return a valid download link.', 502);
    }
    const fileRes = await fetch(link);
    if (!fileRes.ok) {
      throw new HttpError(`Subtitle file fetch failed (${fileRes.status}).`, 502);
    }
    rawBytes = await readResponseBytesWithLimit(fileRes);
  }

  let content: string;
  try {
    content = await extractAndValidateSubtitleText(rawBytes, {
      season: typeof movie.season === 'number' ? movie.season : null,
      episode: typeof movie.episode === 'number' ? movie.episode : null,
    });
  } catch (err) {
    throw new HttpError(
      err instanceof Error ? err.message : 'Invalid subtitle file.',
      422,
    );
  }

  const lang = normalizeSubtitleLang(params.lang, 'en');
  const label = formatOnlineSubtitleLabel(lang, Boolean(params.hi));
  const releaseName = params.releaseName?.trim() || null;

  const { data: saved, error: saveErr } = await db
    .from('cached_subtitles')
    .upsert(
      {
        drive_file_id: driveFileId,
        lang,
        label,
        provider,
        provider_sub_id: providerSubId,
        release_name: releaseName,
        content,
      },
      { onConflict: 'drive_file_id,provider,provider_sub_id' },
    )
    .select(SUBTITLE_CACHE_COLUMNS)
    .single();
  if (saveErr) throw saveErr;

  return {
    track: rowToOnlineTrack(saved as CachedSubtitleDbRow),
    content: saved.content,
    cached: false,
  };
}

async function autoFetchOnlineSubtitle(driveFileId: string, rawLang?: string | null) {
  const lang = normalizeSubtitleLang(rawLang, 'en');
  const { data: cachedRow, error: cacheErr } = await db
    .from('cached_subtitles')
    .select(SUBTITLE_CACHE_COLUMNS)
    .eq('drive_file_id', driveFileId)
    .eq('lang', lang)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (cacheErr) throw cacheErr;
  if (cachedRow) {
    return {
      track: rowToOnlineTrack(cachedRow as CachedSubtitleDbRow),
      content: cachedRow.content,
      cached: true,
      configured: true,
    };
  }

  const target = await loadSubtitleTarget(driveFileId, lang);
  const { configured, candidates } = await searchOnlineProviders(target, { fallbackOnly: true });
  if (!configured || candidates.length === 0) {
    return { track: null, content: null, cached: false, configured };
  }

  for (const candidate of candidates.slice(0, 2)) {
    try {
      const result = await downloadAndCacheSubtitle({
        driveFileId,
        provider: candidate.provider,
        providerSubId: candidate.providerSubId,
        downloadUrl: candidate.downloadUrl,
        lang: candidate.lang,
        hi: candidate.hi,
        releaseName: candidate.releaseName,
      });
      return { ...result, configured: true };
    } catch (err) {
      if (err instanceof HttpError && err.status === 429) {
        throw err;
      }
      console.warn(`Auto-fetch candidate failed (${candidate.provider}:${candidate.providerSubId}):`, err);
    }
  }

  return { track: null, content: null, cached: false, configured: true };
}

Deno.serve(async (req) => {
  const origins = env('ALLOWED_ORIGIN').split(',').map((o) => o.trim());
  const origin = req.headers.get('Origin') ?? '';
  const cors = {
    'Access-Control-Allow-Origin': origins.includes(origin) ? origin : origins[0],
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);

  try {
    const jwt = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user?.email || !user.app_metadata.providers?.includes('google')) {
      return reply({ error: 'Sign in required' }, 401);
    }
    const { data: allowed, error } = await db.from('allowed_users')
      .select('email, is_admin').eq('email', user.email.toLowerCase()).maybeSingle();
    if (error) throw error;
    if (!allowed) return reply({ error: 'This account is not authorized' }, 403);
    const isAdmin = Boolean(allowed.is_admin);

    const body = await req.json();
    const { action, force, refreshMetadata } = body;
    if (action === 'token') return reply({ ...(await driveToken(Boolean(force))), isAdmin });
    if (action === 'sync') {
      if (Boolean(refreshMetadata) && !isAdmin) {
        return reply({ error: 'Admin access required' }, 403);
      }
      return reply({ count: await sync(Boolean(refreshMetadata)) });
    }
    if (action === 'subtitles_search') {
      const driveFileId = typeof body.driveFileId === 'string' ? body.driveFileId : '';
      const lang = typeof body.lang === 'string' ? body.lang : 'en';
      const query = typeof body.query === 'string' ? body.query : undefined;
      const target = await loadSubtitleTarget(driveFileId, lang, query);
      return reply(await searchOnlineProviders(target));
    }
    if (action === 'subtitles_download') {
      const driveFileId = typeof body.driveFileId === 'string' ? body.driveFileId : '';
      const provider = body.provider as SubtitleProvider;
      const providerSubId = typeof body.providerSubId === 'string' ? body.providerSubId : '';
      const downloadUrl = typeof body.downloadUrl === 'string' ? body.downloadUrl : null;
      const lang = typeof body.lang === 'string' ? body.lang : 'en';
      const hi = Boolean(body.hi);
      const releaseName = typeof body.releaseName === 'string' ? body.releaseName : null;
      return reply(
        await downloadAndCacheSubtitle({
          driveFileId,
          provider,
          providerSubId,
          downloadUrl,
          lang,
          hi,
          releaseName,
        }),
      );
    }
    if (action === 'subtitles_auto') {
      const driveFileId = typeof body.driveFileId === 'string' ? body.driveFileId : '';
      const lang = typeof body.lang === 'string' ? body.lang : 'en';
      if (!driveFileId.trim()) return reply({ error: 'driveFileId is required' }, 400);
      return reply(await autoFetchOnlineSubtitle(driveFileId, lang));
    }
    return reply({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    if (e instanceof HttpError) {
      return reply({ error: e.message }, e.status);
    }
    const message = e instanceof Error
      ? e.message
      : typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string'
        ? e.message
        : 'Server error';
    return reply({ error: message }, 500);
  }
});
