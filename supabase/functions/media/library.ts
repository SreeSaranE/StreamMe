// Pure helpers: turn a Drive folder listing into movie rows.
export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  videoMediaMetadata?: { durationMillis?: string };
}

const VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const SUB_EXT = /\.(srt|vtt)$/i;
const NOISE = /\b(2160p|1080p|720p|480p|4k|bluray|blu-ray|web-?dl|webrip|hdrip|brrip|x26[45]|h\.?26[45]|hevc|hdr)\b.*$/i;

const base = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase();

const isVideo = (f: DriveFile) => f.mimeType.startsWith('video/') || VIDEO_EXT.test(f.name);

export function parseTitle(name: string): { title: string; year: number | null } {
  let s = name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ');
  let year: number | null = null;
  // Use the last year-like number that has text before it ("2001 A Space Odyssey 1968").
  const years = [...s.matchAll(/[([]?\b(19\d\d|20\d\d)\b[)\]]?/g)].filter((m) => m.index > 0);
  const last = years.at(-1);
  if (last) {
    year = Number(last[1]);
    s = s.slice(0, last.index);
  }
  s = s.replace(NOISE, '').replace(/[\s\-([]+$/, '').trim();
  return { title: s || name, year };
}

// Sidecar files sit next to the movie: Movie.mp4, Movie.jpg, Movie.en.srt
export function toMovies(files: DriveFile[], folder: string) {
  return files.filter(isVideo).filter((f) => Number(f.size) > 0).map((video) => {
    const stem = base(video.name);
    const poster = files.find((f) => IMAGE_EXT.test(f.name) && base(f.name) === stem);
    const subs = files.filter(
      (f) => SUB_EXT.test(f.name) && (base(f.name) === stem || base(f.name).startsWith(stem + '.')),
    );
    const sub = subs.find((f) => /\.(en|eng)\.[^.]+$/i.test(f.name)) ?? subs[0];
    const ms = Number(video.videoMediaMetadata?.durationMillis);
    return {
      drive_file_id: video.id,
      name: video.name,
      ...parseTitle(video.name),
      folder,
      mime_type: video.mimeType.startsWith('video/') ? video.mimeType : 'video/mp4',
      size: Number(video.size),
      duration_seconds: ms ? Math.round(ms / 1000) : null,
      poster_file_id: poster?.id ?? null,
      poster_mime_type: poster ? (/\.png$/i.test(poster.name) ? 'image/png' : /\.webp$/i.test(poster.name) ? 'image/webp' : 'image/jpeg') : null,
      subtitle_file_id: sub?.id ?? null,
      modified_time: video.modifiedTime ?? null,
    };
  });
}

export interface TmdbMovieResult {
  id: number;
  title?: string;
  release_date?: string;
  poster_path?: string | null;
  overview?: string | null;
}

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';

export function buildTmdbRequest(
  title: string,
  year: number | null,
  token: string,
): { url: string; headers: Record<string, string> } {
  const params = new URLSearchParams({
    query: title,
    include_adult: 'false',
    language: 'en-US',
    ...(year ? { year: String(year) } : {}),
  });
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token.includes('.')) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    params.set('api_key', token);
  }
  return {
    url: `https://api.themoviedb.org/3/search/movie?${params}`,
    headers,
  };
}

export function pickTmdbMatch(
  results: TmdbMovieResult[],
  year: number | null,
): { poster_url: string | null; overview: string | null } {
  if (!results.length) return { poster_url: null, overview: null };

  const releaseYear = (r: TmdbMovieResult) => {
    const m = /^(\d{4})/.exec(r.release_date ?? '');
    return m ? Number(m[1]) : null;
  };
  const withPoster = results.filter((r) => Boolean(r.poster_path));
  const pool = withPoster.length ? withPoster : results;

  let match: TmdbMovieResult | undefined;
  if (year !== null) {
    match =
      pool.find((r) => releaseYear(r) === year) ??
      pool.find((r) => {
        const y = releaseYear(r);
        return y !== null && Math.abs(y - year) <= 1;
      });
  }
  match ??= pool[0] ?? results[0];

  return {
    poster_url: match.poster_path ? `${TMDB_IMAGE_BASE}${match.poster_path}` : null,
    overview: match.overview?.trim() || null,
  };
}

const PAGE_SIZE = 1000;
export const UPSERT_BATCH_SIZE = 500;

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

export function chunkRows<T>(rows: T[], size = UPSERT_BATCH_SIZE): T[][] {
  if (size <= 0) throw new RangeError('chunk size must be positive');
  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    chunks.push(rows.slice(i, i + size));
  }
  return chunks;
}
