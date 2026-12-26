// The only server code. Holds the Google service account key and:
//   token - gives an allowed user a short-lived, read-only Drive token
//   sync  - scans the shared "media" folder into the movies table
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  buildTmdbRequest,
  chunkRows,
  type DriveFile,
  fetchAllRows,
  pickTmdbMatch,
  type TmdbMovieResult,
  toMovies,
  UPSERT_BATCH_SIZE,
} from './library.ts';

const MAX_TMDB_PER_SYNC = 60;
const TMDB_BATCH_SIZE = 5;

const env = (k: string) => Deno.env.get(k) ?? '';
const secretKey = env('SUPABASE_SECRET_KEYS')
  ? JSON.parse(env('SUPABASE_SECRET_KEYS')).default
  : env('SUPABASE_SERVICE_ROLE_KEY');
const db = createClient(env('SUPABASE_URL'), secretKey, { auth: { persistSession: false } });

const FOLDER = 'application/vnd.google-apps.folder';
let cached: { accessToken: string; expiresAt: number } | null = null;

const b64url = (data: Uint8Array | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function driveToken() {
  if (cached && cached.expiresAt - Date.now() > 10 * 60_000) return cached;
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
  cached = { accessToken: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return cached;
}

async function list(q: string, token: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q,
      pageSize: '1000',
      fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,videoMediaMetadata(durationMillis))',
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

async function sync() {
  const { accessToken } = await driveToken();
  let root = env('DRIVE_FOLDER_ID');
  if (!root) {
    const found = await list(`name = 'media' and mimeType = '${FOLDER}' and trashed = false`, accessToken);
    if (found.length !== 1) {
      throw new Error(found.length
        ? 'Several "media" folders are shared with the service account. Set DRIVE_FOLDER_ID.'
        : 'No "media" folder found. Share it with the service account email.');
    }
    root = found[0].id;
  }

  const rows: ReturnType<typeof toMovies> = [];
  const queue: Array<{ id: string; folder: string; subpath: string[] }> = [
    { id: root, folder: '', subpath: [] },
  ];
  const seen = new Set<string>();
  while (queue.length) {
    const { id, folder, subpath } = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const children = await list(`'${id}' in parents and trashed = false`, accessToken);
    rows.push(...toMovies(children, folder, subpath));
    for (const c of children) {
      if (c.mimeType === FOLDER) {
        if (!folder) queue.push({ id: c.id, folder: c.name, subpath: [] });
        else queue.push({ id: c.id, folder, subpath: [...subpath, c.name] });
      }
    }
  }

  // Written only after the whole scan succeeded. Missing files are hidden, not
  // deleted, so history and favorites survive.
  const syncedAt = new Date().toISOString();
  if (rows.length) {
    const prevRows = await fetchAllRows<{
      drive_file_id: string;
      name: string;
      kind: 'movie' | 'episode';
      series_name: string | null;
      poster_url: string | null;
      overview: string | null;
      series_poster_url: string | null;
      series_overview: string | null;
      tmdb_checked: boolean;
    }>((from, to) =>
      db
        .from('movies')
        .select('drive_file_id, name, kind, series_name, poster_url, overview, series_poster_url, series_overview, tmdb_checked')
        .order('drive_file_id')
        .range(from, to),
    );

    const existing = new Map(prevRows.map((r) => [r.drive_file_id, r]));
    const existingSeries = new Map<
      string,
      { series_poster_url: string | null; series_overview: string | null }
    >();
    for (const prev of prevRows) {
      if (prev.kind === 'episode' && prev.series_name && prev.tmdb_checked) {
        const key = prev.series_name.trim().toLowerCase();
        if (!existingSeries.has(key)) {
          existingSeries.set(key, {
            series_poster_url: prev.series_poster_url ?? prev.poster_url ?? null,
            series_overview: prev.series_overview ?? null,
          });
        }
      }
    }

    const tmdbToken = (env('TMDB_TOKEN') || env('TMDB_API_KEY')).trim();

    const enriched = rows.map((r) => {
      const prev = existing.get(r.drive_file_id);
      const cachedSeries =
        r.kind === 'episode' && r.series_name
          ? existingSeries.get(r.series_name.trim().toLowerCase())
          : undefined;
      return {
        ...r,
        poster_url: prev?.poster_url ?? cachedSeries?.series_poster_url ?? null,
        overview: prev?.overview ?? null,
        series_poster_url: prev?.series_poster_url ?? cachedSeries?.series_poster_url ?? null,
        series_overview: prev?.series_overview ?? cachedSeries?.series_overview ?? null,
        tmdb_checked: Boolean(prev?.tmdb_checked || cachedSeries),
        available: true,
        synced_at: syncedAt,
      };
    });

    if (tmdbToken) {
      const pendingMovies = enriched
        .filter((r) => {
          if (r.kind !== 'movie') return false;
          const prev = existing.get(r.drive_file_id);
          return !prev || !prev.tmdb_checked || prev.name !== r.name || prev.kind !== r.kind;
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

      const pendingSeriesMap = new Map<
        string,
        { title: string; year: number | null; rows: typeof enriched }
      >();
      for (const row of enriched) {
        if (row.kind !== 'episode' || !row.series_name) continue;
        const key = row.series_name.trim().toLowerCase();
        const prev = existing.get(row.drive_file_id);
        const alreadyChecked = existingSeries.has(key) || Boolean(prev?.tmdb_checked && prev.series_name?.trim().toLowerCase() === key);
        if (alreadyChecked) continue;
        const group = pendingSeriesMap.get(key) ?? {
          title: row.series_name.trim(),
          year: row.year,
          rows: [],
        };
        group.rows.push(row);
        pendingSeriesMap.set(key, group);
      }

      const remainingBudget = Math.max(0, MAX_TMDB_PER_SYNC - pendingMovies.length);
      const pendingSeries = [...pendingSeriesMap.values()].slice(0, remainingBudget);

      for (let i = 0; i < pendingSeries.length; i += TMDB_BATCH_SIZE) {
        const batch = pendingSeries.slice(i, i + TMDB_BATCH_SIZE);
        await Promise.all(
          batch.map(async (group) => {
            const match = await fetchTmdb(group.title, group.year, tmdbToken, 'tv');
            if (!match) return;
            for (const row of group.rows) {
              row.series_poster_url = match.poster_url;
              row.series_overview = match.overview;
              row.poster_url = match.poster_url;
              row.tmdb_checked = true;
            }
          }),
        );
      }
    }

    for (const batch of chunkRows(enriched, UPSERT_BATCH_SIZE)) {
      const { error } = await db.from('movies').upsert(batch);
      if (error) throw error;
    }
  }
  const { error } = await db.from('movies').update({ available: false }).lt('synced_at', syncedAt);
  if (error) throw error;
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

    const { action } = await req.json();
    if (action === 'token') return reply(await driveToken());
    if (action === 'sync') return reply({ count: await sync() });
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
