// Pure helpers: turn a Drive folder listing into movie rows.
export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  videoMediaMetadata?: { durationMillis?: string };
}

interface SubtitleTrack {
  id: string;
  lang: string;
  label: string;
}

interface AudioTrack {
  id: string;
  lang: string;
  label: string;
  mime_type: string;
  size: number;
}

const VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov)$/i;
// Deliberately exclude .webm so it never collides with VIDEO_EXT.
const AUDIO_EXT = /\.(m4a|aac|mp3|ogg|opus)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const SUB_EXT = /\.(srt|vtt)$/i;
const NOISE = /\b(2160p|1080p|720p|480p|4k|bluray|blu-ray|web-?dl|webrip|hdrip|brrip|x26[45]|h\.?26[45]|hevc|hdr)\b.*$/i;

const LANG_MAP: Record<string, { lang: string; label: string }> = {
  en: { lang: 'en', label: 'English' },
  eng: { lang: 'en', label: 'English' },
  hi: { lang: 'hi', label: 'Hindi' },
  hin: { lang: 'hi', label: 'Hindi' },
  ta: { lang: 'ta', label: 'Tamil' },
  tam: { lang: 'ta', label: 'Tamil' },
  te: { lang: 'te', label: 'Telugu' },
  tel: { lang: 'te', label: 'Telugu' },
  ml: { lang: 'ml', label: 'Malayalam' },
  mal: { lang: 'ml', label: 'Malayalam' },
  kn: { lang: 'kn', label: 'Kannada' },
  kan: { lang: 'kn', label: 'Kannada' },
  bn: { lang: 'bn', label: 'Bengali' },
  ben: { lang: 'bn', label: 'Bengali' },
  mr: { lang: 'mr', label: 'Marathi' },
  mar: { lang: 'mr', label: 'Marathi' },
  pa: { lang: 'pa', label: 'Punjabi' },
  pan: { lang: 'pa', label: 'Punjabi' },
  ur: { lang: 'ur', label: 'Urdu' },
  urd: { lang: 'ur', label: 'Urdu' },
  es: { lang: 'es', label: 'Spanish' },
  spa: { lang: 'es', label: 'Spanish' },
  fr: { lang: 'fr', label: 'French' },
  fra: { lang: 'fr', label: 'French' },
  fre: { lang: 'fr', label: 'French' },
  de: { lang: 'de', label: 'German' },
  deu: { lang: 'de', label: 'German' },
  ger: { lang: 'de', label: 'German' },
  it: { lang: 'it', label: 'Italian' },
  ita: { lang: 'it', label: 'Italian' },
  pt: { lang: 'pt', label: 'Portuguese' },
  por: { lang: 'pt', label: 'Portuguese' },
  ja: { lang: 'ja', label: 'Japanese' },
  jpn: { lang: 'ja', label: 'Japanese' },
  ko: { lang: 'ko', label: 'Korean' },
  kor: { lang: 'ko', label: 'Korean' },
  zh: { lang: 'zh', label: 'Chinese' },
  zho: { lang: 'zh', label: 'Chinese' },
  chi: { lang: 'zh', label: 'Chinese' },
  ru: { lang: 'ru', label: 'Russian' },
  rus: { lang: 'ru', label: 'Russian' },
  ar: { lang: 'ar', label: 'Arabic' },
  ara: { lang: 'ar', label: 'Arabic' },
  tr: { lang: 'tr', label: 'Turkish' },
  tur: { lang: 'tr', label: 'Turkish' },
  th: { lang: 'th', label: 'Thai' },
  tha: { lang: 'th', label: 'Thai' },
  vi: { lang: 'vi', label: 'Vietnamese' },
  vie: { lang: 'vi', label: 'Vietnamese' },
  id: { lang: 'id', label: 'Indonesian' },
  ind: { lang: 'id', label: 'Indonesian' },
  nl: { lang: 'nl', label: 'Dutch' },
  nld: { lang: 'nl', label: 'Dutch' },
  dut: { lang: 'nl', label: 'Dutch' },
  pl: { lang: 'pl', label: 'Polish' },
  pol: { lang: 'pl', label: 'Polish' },
  sv: { lang: 'sv', label: 'Swedish' },
  swe: { lang: 'sv', label: 'Swedish' },
  no: { lang: 'no', label: 'Norwegian' },
  nor: { lang: 'no', label: 'Norwegian' },
  da: { lang: 'da', label: 'Danish' },
  dan: { lang: 'da', label: 'Danish' },
  fi: { lang: 'fi', label: 'Finnish' },
  fin: { lang: 'fi', label: 'Finnish' },
};

const QUALIFIER_LABELS: Record<string, string> = {
  sdh: 'SDH',
  cc: 'CC',
  hi: 'HI',
  forced: 'Forced',
  commentary: 'Commentary',
};

const base = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase();

const isVideo = (f: DriveFile) =>
  !AUDIO_EXT.test(f.name) && (f.mimeType.startsWith('video/') || VIDEO_EXT.test(f.name));

function audioMimeType(file: DriveFile): string {
  if (/\.m4a$/i.test(file.name)) return 'audio/mp4';
  if (/\.aac$/i.test(file.name)) return 'audio/aac';
  if (/\.mp3$/i.test(file.name)) return 'audio/mpeg';
  if (/\.(ogg|opus)$/i.test(file.name)) return 'audio/ogg';
  return file.mimeType.startsWith('audio/') ? file.mimeType : 'audio/mp4';
}

function titleCase(s: string): string {
  return s
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function formatQualifier(q: string): string {
  const lower = q.toLowerCase();
  if (QUALIFIER_LABELS[lower]) return QUALIFIER_LABELS[lower];
  return titleCase(q);
}

export function parseTrackMeta(
  suffix: string,
  fallbackLabel: string,
): { lang: string; label: string } {
  const trimmed = suffix.replace(/^\.+/, '').trim();
  if (!trimmed) return { lang: 'und', label: fallbackLabel };

  const parts = trimmed.split('.').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { lang: 'und', label: fallbackLabel };

  const firstLower = parts[0].toLowerCase();
  const mapped = LANG_MAP[firstLower];
  if (mapped) {
    const rest = parts
      .slice(1)
      .filter((p) => !/^\d+$/.test(p))
      .map(formatQualifier)
      .filter(Boolean);
    return {
      lang: mapped.lang,
      label: rest.length ? `${mapped.label} (${rest.join(', ')})` : mapped.label,
    };
  }

  const labelParts = parts.filter((p) => !/^\d+$/.test(p));
  const label = titleCase(labelParts.join(' ')) || fallbackLabel;
  return { lang: 'und', label };
}

function dedupeLabels<T extends { label: string }>(tracks: T[]): T[] {
  const counts = new Map<string, number>();
  return tracks.map((track) => {
    const seen = (counts.get(track.label) ?? 0) + 1;
    counts.set(track.label, seen);
    return seen === 1 ? track : { ...track, label: `${track.label} ${seen}` };
  });
}

function sortTracks<T extends { lang: string; label: string }>(tracks: T[]): T[] {
  return [...tracks].sort((a, b) => {
    if (a.lang === 'en' && b.lang !== 'en') return -1;
    if (b.lang === 'en' && a.lang !== 'en') return 1;
    return a.label.localeCompare(b.label);
  });
}

function sidecarSuffix(fileName: string, videoStemLength: number): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  return withoutExt.slice(videoStemLength).replace(/^\./, '');
}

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

// Sidecar files sit next to the movie: Movie.mp4, Movie.jpg, Movie.en.srt, Movie.hi.m4a
export function toMovies(files: DriveFile[], folder: string) {
  return files.filter(isVideo).filter((f) => Number(f.size) > 0).map((video) => {
    const stem = base(video.name);
    const stemLen = video.name.replace(/\.[^.]+$/, '').length;
    const poster = files.find((f) => IMAGE_EXT.test(f.name) && base(f.name) === stem);
    const rawSubs: SubtitleTrack[] = files
      .filter((f) => SUB_EXT.test(f.name) && (base(f.name) === stem || base(f.name).startsWith(stem + '.')))
      .map((f) => ({
        id: f.id,
        ...parseTrackMeta(sidecarSuffix(f.name, stemLen), 'Subtitles'),
      }));
    const subtitles = dedupeLabels(sortTracks(rawSubs));

    const rawAudio: AudioTrack[] = files
      .filter(
        (f) =>
          AUDIO_EXT.test(f.name) &&
          Number(f.size) > 0 &&
          (base(f.name) === stem || base(f.name).startsWith(stem + '.')),
      )
      .map((f) => ({
        id: f.id,
        ...parseTrackMeta(sidecarSuffix(f.name, stemLen), 'Alternate Audio'),
        mime_type: audioMimeType(f),
        size: Number(f.size),
      }));
    const audio_tracks = dedupeLabels(sortTracks(rawAudio));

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
      subtitle_file_id: subtitles[0]?.id ?? null,
      subtitles,
      audio_tracks,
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
