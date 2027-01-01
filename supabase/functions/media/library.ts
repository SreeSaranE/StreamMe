// Pure helpers: turn a Drive folder listing into movie rows.
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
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
const SERIES_FOLDER_RE = /^(series|web\s*series|tv|tv\s*shows|shows)$/i;
const SEASON_FOLDER_RE = /^(?:season|s)\s*(\d+)$/i;
const EXTRA_FOLDER_RE = /^extras?$/i;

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

interface ParsedEpisode {
  series_name: string;
  year: number | null;
  season: number;
  episode: number | null;
  episode_title: string | null;
  title: string;
}

function cleanEpisodeTitle(raw: string): string | null {
  const cleaned = raw
    .replace(/[._]+/g, ' ')
    .replace(NOISE, '')
    .replace(/^[\s\-:]+/, '')
    .replace(/[\s\-([]+$/, '')
    .trim();
  return cleaned || null;
}

export function parseEpisode(
  name: string,
  folder: string,
  subpath: string[] = [],
): ParsedEpisode | null {
  const stem = name.replace(/\.[^.]+$/, '');
  const sxe = /\bS(\d{1,2})\s*E(\d{1,3})\b/i.exec(stem) ?? /\b(\d{1,2})x(\d{1,3})\b/i.exec(stem);
  const extraSeg = subpath.slice(1).find((seg) => EXTRA_FOLDER_RE.test(seg.trim()));
  const seasonSeg = subpath.find((seg) => SEASON_FOLDER_RE.test(seg.trim()));
  const seasonFromPath = extraSeg
    ? 0
    : seasonSeg
      ? Number(SEASON_FOLDER_RE.exec(seasonSeg.trim())![1])
      : null;
  const isSeriesFolder = SERIES_FOLDER_RE.test(folder.trim()) && subpath.length >= 1;

  if (!sxe && seasonFromPath === null && !isSeriesFolder) return null;

  let series_name = '';
  let year: number | null = null;
  if (subpath.length >= 1 && !SEASON_FOLDER_RE.test(subpath[0].trim())) {
    const parsedFolder = parseTitle(subpath[0]);
    series_name = parsedFolder.title;
    year = parsedFolder.year;
  } else if (sxe && sxe.index > 0) {
    const before = stem.slice(0, sxe.index).replace(/[\s._\-([\]()]+$/, '');
    const parsedBefore = parseTitle(before);
    series_name = parsedBefore.title;
    year = parsedBefore.year;
  }
  if (!series_name) {
    series_name = folder.trim() || 'Series';
  }

  let season = seasonFromPath ?? 1;
  let episode: number | null = null;
  let episode_title: string | null = null;

  if (sxe) {
    season = extraSeg ? 0 : Number(sxe[1]);
    episode = Number(sxe[2]);
    episode_title = cleanEpisodeTitle(stem.slice(sxe.index + sxe[0].length));
  } else {
    const epMatch = extraSeg
      ? /(?:^|[\s._])(?:episode|ep|e)\s*0*(\d{1,3})\b/i.exec(stem)
      : /\b(?:episode|ep|e)\s*0*(\d{1,3})\b/i.exec(stem);
    const leadMatch = extraSeg
      ? /^0*(\d{1,3})(?:\s*[-_]\s*|\.\s+)(.+)$/.exec(stem.trim())
      : /^0*(\d{1,3})(?:\s*[-._\s]+(.*))?$/.exec(stem.trim());
    if (epMatch) {
      episode = Number(epMatch[1]);
      episode_title = cleanEpisodeTitle(stem.slice(epMatch.index + epMatch[0].length));
    } else if (leadMatch) {
      episode = Number(leadMatch[1]);
      episode_title = leadMatch[2] ? cleanEpisodeTitle(leadMatch[2]) : null;
    } else {
      episode_title = cleanEpisodeTitle(stem);
    }
  }

  const title =
    episode_title ||
    (episode != null ? `Episode ${episode}` : parseTitle(name).title);

  return { series_name, year, season, episode, episode_title, title };
}

// Sidecar files sit next to the movie: Movie.mp4, Movie.jpg, Movie.en.srt, Movie.hi.m4a
export function toMovies(files: DriveFile[], folder: string, subpath: string[] = []) {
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

    const ep = parseEpisode(video.name, folder, subpath);
    const ms = Number(video.videoMediaMetadata?.durationMillis);
    const baseRow = {
      drive_file_id: video.id,
      name: video.name,
      folder,
      mime_type: video.mimeType.startsWith('video/') ? video.mimeType : 'video/mp4',
      size: Number(video.size),
      duration_seconds: ms ? Math.round(ms / 1000) : null,
      poster_file_id: poster?.id ?? null,
      poster_mime_type: poster ? (/\.png$/i.test(poster.name) ? 'image/png' : /\.webp$/i.test(poster.name) ? 'image/webp' : 'image/jpeg') : null,
      subtitles,
      audio_tracks,
      modified_time: video.modifiedTime ?? null,
    };

    if (ep) {
      return {
        ...baseRow,
        title: ep.title,
        year: ep.year,
        kind: 'episode' as const,
        collection_name: null,
        series_name: ep.series_name,
        season: ep.season,
        episode: ep.episode,
        episode_title: ep.episode_title,
      };
    }

    return {
      ...baseRow,
      ...parseTitle(video.name),
      kind: 'movie' as const,
      collection_name: subpath.length > 0 ? subpath[0] : null,
      series_name: null,
      season: null,
      episode: null,
      episode_title: null,
    };
  });
}

export function buildMoviesFromFlatDriveList(allFiles: DriveFile[], rootId?: string) {
  const folderIds = new Set<string>();
  const childrenByParent = new Map<string, DriveFile[]>();
  const childIdsByParent = new Map<string, Set<string>>();

  for (const file of allFiles) {
    if (file.mimeType === FOLDER_MIME) folderIds.add(file.id);
    for (const parentId of file.parents ?? []) {
      let seenChildren = childIdsByParent.get(parentId);
      if (!seenChildren) {
        seenChildren = new Set<string>();
        childIdsByParent.set(parentId, seenChildren);
      }
      if (seenChildren.has(file.id)) continue;
      seenChildren.add(file.id);
      let list = childrenByParent.get(parentId);
      if (!list) {
        list = [];
        childrenByParent.set(parentId, list);
      }
      list.push(file);
    }
  }

  let root = rootId?.trim() || '';
  if (!root) {
    const matching = allFiles.filter(
      (f) => f.mimeType === FOLDER_MIME && f.name.trim().toLowerCase() === 'media',
    );
    const topLevel = matching.filter(
      (f) => !(f.parents ?? []).some((parentId) => folderIds.has(parentId)),
    );
    const candidates = topLevel.length ? topLevel : matching;
    if (candidates.length !== 1) {
      throw new Error(
        candidates.length > 1
          ? 'Several "media" folders are shared with the service account. Set DRIVE_FOLDER_ID.'
          : 'No "media" folder found. Share it with the service account email.',
      );
    }
    root = candidates[0].id;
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
    const children = childrenByParent.get(id) ?? [];
    rows.push(...toMovies(children, folder, subpath));
    for (const c of children) {
      if (c.mimeType === FOLDER_MIME) {
        queue.push({
          id: c.id,
          folder: folder || c.name,
          subpath: folder ? [...subpath, c.name] : [],
        });
      }
    }
  }

  return rows;
}

export interface TmdbMovieResult {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  overview?: string | null;
}

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';

export function buildTmdbRequest(
  title: string,
  year: number | null,
  token: string,
  kind: 'movie' | 'tv' = 'movie',
): { url: string; headers: Record<string, string> } {
  const yearParam = kind === 'tv' ? 'first_air_date_year' : 'year';
  const params = new URLSearchParams({
    query: title,
    include_adult: 'false',
    language: 'en-US',
    ...(year ? { [yearParam]: String(year) } : {}),
  });
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token.includes('.')) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    params.set('api_key', token);
  }
  return {
    url: `https://api.themoviedb.org/3/search/${kind}?${params}`,
    headers,
  };
}

export function pickTmdbMatch(
  results: TmdbMovieResult[],
  year: number | null,
): { tmdb_id: number | null; poster_url: string | null; overview: string | null } {
  if (!results.length) return { tmdb_id: null, poster_url: null, overview: null };

  const releaseYear = (r: TmdbMovieResult) => {
    const m = /^(\d{4})/.exec(r.release_date ?? r.first_air_date ?? '');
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
    tmdb_id: Number.isInteger(match.id) && match.id > 0 ? match.id : null,
    poster_url: match.poster_path ? `${TMDB_IMAGE_BASE}${match.poster_path}` : null,
    overview: match.overview?.trim() || null,
  };
}

export function shouldLookupTmdbMovie(
  prev: { name: string; kind: string; tmdb_checked: boolean } | undefined,
  row: { name: string; kind: string },
  refreshMetadata = false,
): boolean {
  if (refreshMetadata) return true;
  return !prev || !prev.tmdb_checked || prev.name !== row.name || prev.kind !== row.kind;
}

export function normalizeSeriesKey(name: string): string {
  return name.trim().toLowerCase();
}

export function shouldLookupTmdbSeries(
  seriesKey: string,
  existingSeries: ReadonlyMap<string, { tmdb_checked: boolean }>,
  refreshMetadata = false,
): boolean {
  if (refreshMetadata) return true;
  return !existingSeries.get(seriesKey)?.tmdb_checked;
}

export interface ComparableMovieRow {
  drive_file_id: string;
  name: string;
  title: string;
  year: number | null;
  folder: string;
  mime_type: string;
  size: number | string;
  duration_seconds: number | null;
  poster_file_id: string | null;
  poster_mime_type: string | null;
  modified_time: string | null;
  available: boolean;
  poster_url: string | null;
  overview: string | null;
  tmdb_id?: number | null;
  tmdb_checked: boolean;
  subtitles?: SubtitleTrack[] | null;
  audio_tracks?: AudioTrack[] | null;
  kind: 'movie' | 'episode';
  collection_name: string | null;
  series_name: string | null;
  season: number | null;
  episode: number | null;
  episode_title: string | null;
}

export interface ComparableSeriesRow {
  series_key: string;
  name: string;
  poster_url: string | null;
  overview: string | null;
  tmdb_id?: number | null;
  tmdb_checked: boolean;
}

function sameTimestamp(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a === b;
  return ta === tb;
}

function sameSubtitles(
  a: SubtitleTrack[] | null | undefined,
  b: SubtitleTrack[] | null | undefined,
): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) {
    if (la[i].id !== lb[i].id || la[i].lang !== lb[i].lang || la[i].label !== lb[i].label) {
      return false;
    }
  }
  return true;
}

function sameAudioTracks(
  a: AudioTrack[] | null | undefined,
  b: AudioTrack[] | null | undefined,
): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) {
    if (
      la[i].id !== lb[i].id ||
      la[i].lang !== lb[i].lang ||
      la[i].label !== lb[i].label ||
      la[i].mime_type !== lb[i].mime_type ||
      Number(la[i].size) !== Number(lb[i].size)
    ) {
      return false;
    }
  }
  return true;
}

export function hasMovieChanged(
  prev: ComparableMovieRow | undefined,
  next: ComparableMovieRow,
): boolean {
  if (!prev) return true;
  return (
    prev.name !== next.name ||
    prev.title !== next.title ||
    (prev.year ?? null) !== (next.year ?? null) ||
    prev.folder !== next.folder ||
    prev.mime_type !== next.mime_type ||
    Number(prev.size) !== Number(next.size) ||
    (prev.duration_seconds ?? null) !== (next.duration_seconds ?? null) ||
    (prev.poster_file_id ?? null) !== (next.poster_file_id ?? null) ||
    (prev.poster_mime_type ?? null) !== (next.poster_mime_type ?? null) ||
    !sameTimestamp(prev.modified_time, next.modified_time) ||
    Boolean(prev.available) !== Boolean(next.available) ||
    (prev.poster_url ?? null) !== (next.poster_url ?? null) ||
    (prev.overview ?? null) !== (next.overview ?? null) ||
    (prev.tmdb_id ?? null) !== (next.tmdb_id ?? null) ||
    Boolean(prev.tmdb_checked) !== Boolean(next.tmdb_checked) ||
    prev.kind !== next.kind ||
    (prev.collection_name ?? null) !== (next.collection_name ?? null) ||
    (prev.series_name ?? null) !== (next.series_name ?? null) ||
    (prev.season ?? null) !== (next.season ?? null) ||
    (prev.episode ?? null) !== (next.episode ?? null) ||
    (prev.episode_title ?? null) !== (next.episode_title ?? null) ||
    !sameSubtitles(prev.subtitles, next.subtitles) ||
    !sameAudioTracks(prev.audio_tracks, next.audio_tracks)
  );
}

export function hasSeriesChanged(
  prev: ComparableSeriesRow | undefined,
  next: ComparableSeriesRow,
): boolean {
  if (!prev) return true;
  return (
    prev.name !== next.name ||
    (prev.poster_url ?? null) !== (next.poster_url ?? null) ||
    (prev.overview ?? null) !== (next.overview ?? null) ||
    (prev.tmdb_id ?? null) !== (next.tmdb_id ?? null) ||
    Boolean(prev.tmdb_checked) !== Boolean(next.tmdb_checked)
  );
}

export function getMissingAvailableIds(
  prevRows: ReadonlyArray<{ drive_file_id: string; available: boolean }>,
  scannedIds: ReadonlySet<string>,
): string[] {
  const missing: string[] = [];
  for (const row of prevRows) {
    if (row.available && !scannedIds.has(row.drive_file_id)) {
      missing.push(row.drive_file_id);
    }
  }
  return missing;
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
