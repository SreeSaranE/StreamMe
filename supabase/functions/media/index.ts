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

const MAX_TMDB_PER_SYNC = 60;
const TMDB_BATCH_SIZE = 5;
const MIN_FORCE_REFRESH_MS = 10_000;

const env = (k: string) => Deno.env.get(k) ?? '';
const secretKey = env('SUPABASE_SECRET_KEYS')
  ? JSON.parse(env('SUPABASE_SECRET_KEYS')).default
  : env('SUPABASE_SERVICE_ROLE_KEY');
const db = createClient(env('SUPABASE_URL'), secretKey, { auth: { persistSession: false } });

let cached: { accessToken: string; expiresAt: number; fetchedAt: number } | null = null;
let pendingToken: Promise<{ accessToken: string; expiresAt: number }> | null = null;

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
): Promise<{ poster_url: string | null; overview: string | null } | null> {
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
            'drive_file_id, name, title, year, folder, mime_type, size, duration_seconds, poster_file_id, poster_mime_type, modified_time, available, poster_url, overview, tmdb_checked, subtitles, audio_tracks, kind, collection_name, series_name, season, episode, episode_title',
          )
          .order('drive_file_id')
          .range(from, to),
      ),
      fetchAllRows<{
        series_key: string;
        name: string;
        poster_url: string | null;
        overview: string | null;
        tmdb_checked: boolean;
      }>((from, to) =>
        db
          .from('series')
          .select('series_key, name, poster_url, overview, tmdb_checked')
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
            entry.poster_url = match.poster_url;
            entry.overview = match.overview;
            entry.tmdb_checked = true;
          }),
        );
      }
    }

    const seriesRows = [...scannedSeries.values()].map(
      ({ series_key, name, poster_url, overview, tmdb_checked, synced_at }) => ({
        series_key,
        name,
        poster_url,
        overview,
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
      .select('email').eq('email', user.email.toLowerCase()).maybeSingle();
    if (error) throw error;
    if (!allowed) return reply({ error: 'This account is not authorized' }, 403);

    const { action, force, refreshMetadata } = await req.json();
    if (action === 'token') return reply(await driveToken(Boolean(force)));
    if (action === 'sync') return reply({ count: await sync(Boolean(refreshMetadata)) });
    return reply({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    const message = e instanceof Error
      ? e.message
      : typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string'
        ? e.message
        : 'Server error';
    return reply({ error: message }, 500);
  }
});
