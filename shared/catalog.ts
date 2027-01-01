import { resolveSubtitles } from './playback';
import type {
  LibraryStats,
  Movie,
  Progress,
  SeriesMeta,
  SubtitleAuditItem,
  SubtitleTrack,
} from './types';

export interface CollectionItem {
  kind: 'collection';
  name: string;
  folder: string;
  movies: Movie[];
  posterMovie: Movie;
}

export interface SeriesItem {
  kind: 'series';
  name: string;
  folder: string;
  episodes: Movie[];
  seasons: number[];
  posterMovie: Movie;
  overview: string | null;
}

export type BrowseItem =
  | { kind: 'movie'; movie: Movie }
  | CollectionItem
  | SeriesItem;

export const EXTRA_SEASON = 0;

export const isEpisode = (m: Movie): boolean => m.kind === 'episode';

export const isExtraEpisode = (m: Pick<Movie, 'season'>): boolean => m.season === EXTRA_SEASON;

export function hydrateSeriesMetadata(movies: Movie[], seriesList: SeriesMeta[]): Movie[] {
  if (!seriesList.length) return movies;
  const byKey = new Map<string, SeriesMeta>();
  for (const s of seriesList) {
    const key = (s.series_key || s.name || '').trim().toLowerCase();
    if (key) byKey.set(key, s);
  }
  if (!byKey.size) return movies;
  return movies.map((m) => {
    if (!isEpisode(m) || !m.series_name?.trim()) return m;
    const meta = byKey.get(m.series_name.trim().toLowerCase());
    if (!meta) return m;
    return {
      ...m,
      series_poster_url: meta.poster_url ?? m.series_poster_url ?? null,
      series_overview: meta.overview ?? m.series_overview ?? null,
    };
  });
}

export function formatSeasonLabel(season: number): string {
  return season === EXTRA_SEASON ? 'Extra' : `Season ${season}`;
}

export function sortSeasons(seasons: number[]): number[] {
  return [...seasons].sort((a, b) => {
    if (a === b) return 0;
    if (a === EXTRA_SEASON) return 1;
    if (b === EXTRA_SEASON) return -1;
    return a - b;
  });
}

export function formatEpisodeCode(season?: number | null, episode?: number | null): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (season === EXTRA_SEASON) return episode != null ? `Extra ${pad(episode)}` : 'Extra';
  if (season != null && episode != null) return `S${pad(season)}E${pad(episode)}`;
  if (season != null) return `S${pad(season)}`;
  if (episode != null) return `E${pad(episode)}`;
  return '';
}

export function formatYearRange(movies: Movie[]): string {
  const years = movies
    .map((m) => m.year)
    .filter((y): y is number => typeof y === 'number' && Number.isFinite(y));
  if (!years.length) return '';
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? String(min) : `${min}–${max}`;
}

export function sortMoviesChronologically(movies: Movie[]): Movie[] {
  return [...movies].sort((a, b) => {
    const ya = a.year ?? Number.POSITIVE_INFINITY;
    const yb = b.year ?? Number.POSITIVE_INFINITY;
    if (ya !== yb) return ya - yb;
    return a.title.localeCompare(b.title);
  });
}

export function sortEpisodes(episodes: Movie[]): Movie[] {
  return [...episodes].sort((a, b) => {
    const sa = a.season ?? 1;
    const sb = b.season ?? 1;
    if (sa !== sb) {
      if (sa === EXTRA_SEASON) return 1;
      if (sb === EXTRA_SEASON) return -1;
      return sa - sb;
    }
    const ea = a.episode ?? Number.POSITIVE_INFINITY;
    const eb = b.episode ?? Number.POSITIVE_INFINITY;
    if (ea !== eb) return ea - eb;
    return a.title.localeCompare(b.title);
  });
}

function hasPoster(m: Movie): boolean {
  return Boolean((m.poster_file_id && m.poster_mime_type) || m.poster_url || m.series_poster_url);
}

export function groupBrowseItems(movies: Movie[]): BrowseItem[] {
  const seriesBuckets = new Map<string, { name: string; folder: string; list: Movie[] }>();
  const collectionBuckets = new Map<string, { name: string; folder: string; list: Movie[] }>();
  const standalone: Movie[] = [];

  for (const m of movies) {
    if (isEpisode(m) && m.series_name?.trim()) {
      const name = m.series_name.trim();
      const key = name.toLowerCase();
      const bucket = seriesBuckets.get(key) ?? { name, folder: m.folder, list: [] };
      bucket.list.push(m);
      seriesBuckets.set(key, bucket);
    } else if (!isEpisode(m) && m.collection_name?.trim()) {
      const name = m.collection_name.trim();
      const key = name.toLowerCase();
      const bucket = collectionBuckets.get(key) ?? { name, folder: m.folder, list: [] };
      bucket.list.push(m);
      collectionBuckets.set(key, bucket);
    } else {
      standalone.push(m);
    }
  }

  const items: BrowseItem[] = [];

  for (const bucket of seriesBuckets.values()) {
    const episodes = sortEpisodes(bucket.list);
    const seasons = sortSeasons([...new Set(episodes.map((e) => e.season ?? 1))]);
    const posterMovie = episodes.find(hasPoster) ?? episodes[0];
    const overview = episodes.find((e) => e.series_overview?.trim())?.series_overview ?? null;
    items.push({
      kind: 'series',
      name: bucket.name,
      folder: bucket.folder,
      episodes,
      seasons,
      posterMovie,
      overview,
    });
  }

  for (const bucket of collectionBuckets.values()) {
    // Only collapse into a collection card when 2+ movies share the subfolder.
    if (bucket.list.length >= 2) {
      const ordered = sortMoviesChronologically(bucket.list);
      const posterMovie = ordered.find(hasPoster) ?? ordered[0];
      items.push({
        kind: 'collection',
        name: bucket.name,
        folder: bucket.folder,
        movies: ordered,
        posterMovie,
      });
    } else {
      standalone.push(...bucket.list);
    }
  }

  for (const movie of standalone) {
    items.push({ kind: 'movie', movie });
  }

  return items.sort((a, b) => {
    const la = a.kind === 'movie' ? a.movie.title : a.name;
    const lb = b.kind === 'movie' ? b.movie.title : b.name;
    return la.localeCompare(lb);
  });
}

export function getContinueWatching(
  movies: Movie[],
  progress: Record<string, Progress>,
): Movie[] {
  const result: Movie[] = [];
  const seriesLatest = new Map<string, Movie>();

  for (const m of movies) {
    const p = progress[m.drive_file_id];
    if (!p || p.completed) continue;
    if (isEpisode(m) && m.series_name?.trim()) {
      const key = m.series_name.trim().toLowerCase();
      const prev = seriesLatest.get(key);
      if (!prev || p.updated_at.localeCompare(progress[prev.drive_file_id]?.updated_at ?? '') > 0) {
        seriesLatest.set(key, m);
      }
    } else {
      result.push(m);
    }
  }

  result.push(...seriesLatest.values());
  return result.sort((a, b) =>
    (progress[b.drive_file_id]?.updated_at ?? '').localeCompare(
      progress[a.drive_file_id]?.updated_at ?? '',
    ),
  );
}

export function getUpNext(current: Movie, allMovies: Movie[]): Movie[] {
  if (isEpisode(current) && current.series_name?.trim()) {
    const key = current.series_name.trim().toLowerCase();
    const ordered = sortEpisodes(
      allMovies.filter((m) => isEpisode(m) && m.series_name?.trim().toLowerCase() === key),
    );
    const idx = ordered.findIndex((m) => m.drive_file_id === current.drive_file_id);
    if (idx >= 0) return ordered.slice(idx + 1, idx + 7);
    return ordered.filter((m) => m.drive_file_id !== current.drive_file_id).slice(0, 6);
  }

  const others = allMovies.filter((m) => m.drive_file_id !== current.drive_file_id);

  if (current.collection_name?.trim()) {
    const key = current.collection_name.trim().toLowerCase();
    const collection = sortMoviesChronologically(
      allMovies.filter((m) => !isEpisode(m) && m.collection_name?.trim().toLowerCase() === key),
    );
    const idx = collection.findIndex((m) => m.drive_file_id === current.drive_file_id);
    const after = idx >= 0 ? collection.slice(idx + 1) : [];
    const seen = new Set([current.drive_file_id, ...after.map((m) => m.drive_file_id)]);
    const sameFolder = others.filter((m) => !seen.has(m.drive_file_id) && current.folder && m.folder === current.folder);
    return [...after, ...sameFolder].slice(0, 6);
  }

  const sameFolder = others.filter((m) => !isEpisode(m) && current.folder && m.folder === current.folder);
  const rest = others.filter((m) => !isEpisode(m) && (!current.folder || m.folder !== current.folder));
  return [...sameFolder, ...rest].slice(0, 6);
}

export function getNextSeriesEpisode(
  episodes: Movie[],
  progress: Record<string, Progress>,
): Movie | undefined {
  const ordered = sortEpisodes(episodes);
  if (!ordered.length) return undefined;

  const inProgress = ordered
    .filter((ep) => {
      const p = progress[ep.drive_file_id];
      return p && !p.completed;
    })
    .sort((a, b) =>
      (progress[b.drive_file_id]?.updated_at ?? '').localeCompare(
        progress[a.drive_file_id]?.updated_at ?? '',
      ),
    );
  if (inProgress.length) return inProgress[0];

  const regular = ordered.filter((ep) => !isExtraEpisode(ep));
  const pool = regular.length ? regular : ordered;
  const completed = pool
    .filter((ep) => progress[ep.drive_file_id]?.completed)
    .sort((a, b) =>
      (progress[b.drive_file_id]?.updated_at ?? '').localeCompare(
        progress[a.drive_file_id]?.updated_at ?? '',
      ),
    );
  if (completed.length) {
    const lastIdx = pool.findIndex((ep) => ep.drive_file_id === completed[0].drive_file_id);
    if (lastIdx >= 0 && lastIdx + 1 < pool.length) {
      return pool[lastIdx + 1];
    }
  }

  return pool[0];
}

export type BrowseSort = 'title' | 'recent' | 'year';
export type BrowseFilter = 'all' | 'unwatched';

function getBrowseItemLabel(item: BrowseItem): string {
  return item.kind === 'movie' ? item.movie.title : item.name;
}

function getBrowseItemMovies(item: BrowseItem): Movie[] {
  if (item.kind === 'movie') return [item.movie];
  if (item.kind === 'collection') return item.movies;
  return item.episodes;
}

export function isGroupFavorited(movies: Movie[], favorites: ReadonlySet<string>): boolean {
  return movies.length > 0 && movies.every((m) => favorites.has(m.drive_file_id));
}

export function getMyListItems(movies: Movie[], favorites: ReadonlySet<string>): BrowseItem[] {
  const grouped = groupBrowseItems(movies);
  const items: BrowseItem[] = [];

  for (const item of grouped) {
    if (item.kind === 'movie') {
      if (favorites.has(item.movie.drive_file_id)) items.push(item);
    } else if (item.kind === 'series') {
      if (isGroupFavorited(item.episodes, favorites)) {
        items.push(item);
      } else {
        for (const ep of item.episodes) {
          if (favorites.has(ep.drive_file_id)) items.push({ kind: 'movie', movie: ep });
        }
      }
    } else {
      if (isGroupFavorited(item.movies, favorites)) {
        items.push(item);
      } else {
        for (const m of item.movies) {
          if (favorites.has(m.drive_file_id)) items.push({ kind: 'movie', movie: m });
        }
      }
    }
  }

  return items.sort((a, b) => getBrowseItemLabel(a).localeCompare(getBrowseItemLabel(b)));
}

export function filterAndSortBrowseItems(
  items: BrowseItem[],
  options: { sort: BrowseSort; filter: BrowseFilter; progress: Record<string, Progress> },
): BrowseItem[] {
  const filtered =
    options.filter === 'unwatched'
      ? items.filter((item) =>
          getBrowseItemMovies(item).some((m) => !options.progress[m.drive_file_id]?.completed),
        )
      : [...items];

  return filtered.sort((a, b) => {
    if (options.sort === 'recent') {
      const ta = Math.max(0, ...getBrowseItemMovies(a).map((m) => Date.parse(m.added_at) || 0));
      const tb = Math.max(0, ...getBrowseItemMovies(b).map((m) => Date.parse(m.added_at) || 0));
      if (ta !== tb) return tb - ta;
    } else if (options.sort === 'year') {
      const yearsA = getBrowseItemMovies(a)
        .map((m) => m.year)
        .filter((y): y is number => typeof y === 'number' && Number.isFinite(y));
      const yearsB = getBrowseItemMovies(b)
        .map((m) => m.year)
        .filter((y): y is number => typeof y === 'number' && Number.isFinite(y));
      const ya = yearsA.length ? Math.max(...yearsA) : Number.NEGATIVE_INFINITY;
      const yb = yearsB.length ? Math.max(...yearsB) : Number.NEGATIVE_INFINITY;
      if (ya !== yb) return yb - ya;
    }
    return getBrowseItemLabel(a).localeCompare(getBrowseItemLabel(b));
  });
}

export function getRecentlyAdded(
  movies: Movie[],
  limit = 16,
  options?: { filter?: BrowseFilter; progress?: Record<string, Progress> },
): BrowseItem[] {
  return filterAndSortBrowseItems(groupBrowseItems(movies), {
    sort: 'recent',
    filter: options?.filter ?? 'all',
    progress: options?.progress ?? {},
  }).slice(0, limit);
}

export interface HistoryMovieItem {
  kind: 'movie';
  movie: Movie;
  updatedAt: string;
}

export interface HistorySeriesItem {
  kind: 'series';
  name: string;
  episodes: Movie[];
  posterMovie: Movie;
  latestUpdatedAt: string;
  latestEpisode: Movie;
}

export type HistoryItem = HistoryMovieItem | HistorySeriesItem;

function compareEpisodeOrder(a: Movie, b: Movie): number {
  const sa = a.season ?? 1;
  const sb = b.season ?? 1;
  if (sa !== sb) {
    if (sa === EXTRA_SEASON) return 1;
    if (sb === EXTRA_SEASON) return -1;
    return sa - sb;
  }
  const ea = a.episode ?? Number.POSITIVE_INFINITY;
  const eb = b.episode ?? Number.POSITIVE_INFINITY;
  if (ea !== eb) return ea - eb;
  return a.title.localeCompare(b.title);
}

function compareWatchedEpisodes(
  a: Movie,
  b: Movie,
  progress: Record<string, Progress>,
): number {
  const ta = progress[a.drive_file_id]?.updated_at ?? '';
  const tb = progress[b.drive_file_id]?.updated_at ?? '';
  const timeDiff = tb.localeCompare(ta);
  if (timeDiff !== 0) return timeDiff;
  return compareEpisodeOrder(a, b);
}

export function groupHistoryItems(
  movies: Movie[],
  progress: Record<string, Progress>,
): HistoryItem[] {
  const seriesBuckets = new Map<string, { name: string; list: Movie[] }>();
  const items: HistoryItem[] = [];

  for (const m of movies) {
    const p = progress[m.drive_file_id];
    if (!p) continue;
    if (isEpisode(m) && m.series_name?.trim()) {
      const name = m.series_name.trim();
      const key = name.toLowerCase();
      const bucket = seriesBuckets.get(key) ?? { name, list: [] };
      bucket.list.push(m);
      seriesBuckets.set(key, bucket);
    } else {
      items.push({
        kind: 'movie',
        movie: m,
        updatedAt: p.updated_at ?? '',
      });
    }
  }

  for (const bucket of seriesBuckets.values()) {
    const episodes = [...bucket.list].sort((a, b) => compareWatchedEpisodes(a, b, progress));
    const latestEpisode = episodes[0];
    const latestUpdatedAt = progress[latestEpisode.drive_file_id]?.updated_at ?? '';
    const posterMovie = episodes.find(hasPoster) ?? latestEpisode;
    items.push({
      kind: 'series',
      name: bucket.name,
      episodes,
      posterMovie,
      latestUpdatedAt,
      latestEpisode,
    });
  }

  return items.sort((a, b) => {
    const ta = a.kind === 'series' ? a.latestUpdatedAt : a.updatedAt;
    const tb = b.kind === 'series' ? b.latestUpdatedAt : b.updatedAt;
    const timeDiff = tb.localeCompare(ta);
    if (timeDiff !== 0) return timeDiff;
    const la = a.kind === 'series' ? a.name : a.movie.title;
    const lb = b.kind === 'series' ? b.name : b.movie.title;
    return la.localeCompare(lb);
  });
}

export function getSeriesHistoryEpisodes(
  movies: Movie[],
  progress: Record<string, Progress>,
  seriesName: string,
): Movie[] {
  const key = seriesName.trim().toLowerCase();
  if (!key) return [];
  return movies
    .filter(
      (m) =>
        isEpisode(m) &&
        m.series_name?.trim().toLowerCase() === key &&
        Boolean(progress[m.drive_file_id]),
    )
    .sort((a, b) => compareWatchedEpisodes(a, b, progress));
}

export interface DownloadGroupable {
  movie: Movie;
  posterUri?: string | null;
  completedAt?: string;
  createdAt?: string;
}

export interface DownloadedSeasonGroup<T extends DownloadGroupable> {
  season: number | null;
  label: string;
  episodes: T[];
}

export interface DownloadedSeriesGroup<T extends DownloadGroupable> {
  kind: 'series';
  name: string;
  posterItem: T;
  episodes: T[];
  seasons: DownloadedSeasonGroup<T>[];
  hasSeasonInfo: boolean;
  latestTimestamp: string;
}

export interface DownloadedMovieGroup<T extends DownloadGroupable> {
  kind: 'movie';
  item: T;
  latestTimestamp: string;
}

export type DownloadedGroupItem<T extends DownloadGroupable> =
  | DownloadedMovieGroup<T>
  | DownloadedSeriesGroup<T>;

function getDownloadTimestamp(record: DownloadGroupable): string {
  return record.completedAt ?? record.createdAt ?? '';
}

function compareEpisodeForDownloads(a: Movie, b: Movie): number {
  const sa = a.season;
  const sb = b.season;
  if (sa !== sb) {
    if (sa === EXTRA_SEASON) return 1;
    if (sb === EXTRA_SEASON) return -1;
    if (sa == null) return 1;
    if (sb == null) return -1;
    return sa - sb;
  }
  const ea = a.episode ?? Number.POSITIVE_INFINITY;
  const eb = b.episode ?? Number.POSITIVE_INFINITY;
  if (ea !== eb) return ea - eb;
  return a.title.localeCompare(b.title);
}

export function groupCompletedDownloads<T extends DownloadGroupable>(
  records: T[],
): DownloadedGroupItem<T>[] {
  const seriesBuckets = new Map<string, { name: string; list: T[] }>();
  const items: DownloadedGroupItem<T>[] = [];

  for (const record of records) {
    const m = record.movie;
    if (isEpisode(m) && m.series_name?.trim()) {
      const name = m.series_name.trim();
      const key = name.toLowerCase();
      const bucket = seriesBuckets.get(key) ?? { name, list: [] };
      bucket.list.push(record);
      seriesBuckets.set(key, bucket);
    } else {
      items.push({
        kind: 'movie',
        item: record,
        latestTimestamp: getDownloadTimestamp(record),
      });
    }
  }

  for (const bucket of seriesBuckets.values()) {
    const episodes = [...bucket.list].sort((a, b) =>
      compareEpisodeForDownloads(a.movie, b.movie),
    );
    const bySeason = new Map<number, T[]>();
    const unseasoned: T[] = [];

    for (const rec of episodes) {
      if (rec.movie.season != null) {
        const list = bySeason.get(rec.movie.season) ?? [];
        list.push(rec);
        bySeason.set(rec.movie.season, list);
      } else {
        unseasoned.push(rec);
      }
    }

    const hasSeasonInfo = bySeason.size > 0;
    const seasons: DownloadedSeasonGroup<T>[] = [];

    if (hasSeasonInfo) {
      const orderedSeasons = sortSeasons([...bySeason.keys()]);
      const regularSeasons = orderedSeasons.filter((s) => s !== EXTRA_SEASON);
      const hasExtra = orderedSeasons.includes(EXTRA_SEASON);

      for (const s of regularSeasons) {
        seasons.push({
          season: s,
          label: formatSeasonLabel(s),
          episodes: bySeason.get(s)!,
        });
      }
      if (unseasoned.length > 0) {
        seasons.push({
          season: null,
          label: 'Other',
          episodes: unseasoned,
        });
      }
      if (hasExtra) {
        seasons.push({
          season: EXTRA_SEASON,
          label: formatSeasonLabel(EXTRA_SEASON),
          episodes: bySeason.get(EXTRA_SEASON)!,
        });
      }
    } else {
      seasons.push({
        season: null,
        label: '',
        episodes: unseasoned,
      });
    }

    const posterItem =
      episodes.find((r) => Boolean(r.posterUri)) ??
      episodes.find((r) => hasPoster(r.movie)) ??
      episodes[0];

    let latestTimestamp = '';
    for (const rec of episodes) {
      const ts = getDownloadTimestamp(rec);
      if (ts.localeCompare(latestTimestamp) > 0) {
        latestTimestamp = ts;
      }
    }

    items.push({
      kind: 'series',
      name: bucket.name,
      posterItem,
      episodes,
      seasons,
      hasSeasonInfo,
      latestTimestamp,
    });
  }

  return items.sort((a, b) => {
    const timeDiff = b.latestTimestamp.localeCompare(a.latestTimestamp);
    if (timeDiff !== 0) return timeDiff;
    const la = a.kind === 'series' ? a.name : a.item.movie.title;
    const lb = b.kind === 'series' ? b.name : b.item.movie.title;
    return la.localeCompare(lb);
  });
}

export function getLibraryStats(movies: Movie[]): LibraryStats {
  let movieCount = 0;
  let episodeCount = 0;
  let extraCount = 0;
  const seriesKeys = new Set<string>();

  for (const m of movies) {
    if (isEpisode(m)) {
      episodeCount += 1;
      if (isExtraEpisode(m)) extraCount += 1;
      const key = (m.series_name ?? '').trim().toLowerCase();
      if (key) seriesKeys.add(key);
    } else {
      movieCount += 1;
    }
  }

  return {
    movieCount,
    seriesCount: seriesKeys.size,
    episodeCount,
    extraCount,
    totalVideos: movies.length,
  };
}

function compareAuditItems(a: SubtitleAuditItem, b: SubtitleAuditItem): number {
  const titleDiff = a.displayTitle.localeCompare(b.displayTitle);
  if (titleDiff !== 0) return titleDiff;
  if (a.kind === 'episode' && b.kind === 'episode') {
    const sa = a.movie.season ?? 1;
    const sb = b.movie.season ?? 1;
    if (sa !== sb) {
      if (sa === EXTRA_SEASON) return 1;
      if (sb === EXTRA_SEASON) return -1;
      return sa - sb;
    }
    const ea = a.movie.episode ?? Number.POSITIVE_INFINITY;
    const eb = b.movie.episode ?? Number.POSITIVE_INFINITY;
    if (ea !== eb) return ea - eb;
  }
  return a.subtitle.localeCompare(b.subtitle);
}

export function buildSubtitleAudit(
  movies: Movie[],
  cachedByMovie: Record<string, SubtitleTrack[]>,
): SubtitleAuditItem[] {
  const items: SubtitleAuditItem[] = movies.map((movie) => {
    const driveSubtitles = resolveSubtitles(movie);
    const onlineSubtitles = cachedByMovie[movie.drive_file_id] ?? [];
    const seen = new Set<string>();
    for (const s of driveSubtitles) seen.add(s.id);
    for (const s of onlineSubtitles) seen.add(s.id);
    const totalSubtitles = seen.size;

    const ep = isEpisode(movie);
    if (ep) {
      const code = formatEpisodeCode(movie.season, movie.episode);
      const displayTitle = movie.series_name?.trim() || movie.title;
      const epDetail = movie.series_name?.trim()
        ? movie.episode_title || movie.title
        : movie.episode_title || '';
      const subtitle = [code, epDetail].filter(Boolean).join(' · ');
      return {
        movie,
        kind: 'episode',
        displayTitle,
        subtitle,
        driveSubtitles,
        onlineSubtitles,
        totalSubtitles,
        hasSubtitles: totalSubtitles > 0,
      };
    }

    return {
      movie,
      kind: 'movie',
      displayTitle: movie.title,
      subtitle: [movie.year, movie.folder].filter(Boolean).join(' · '),
      driveSubtitles,
      onlineSubtitles,
      totalSubtitles,
      hasSubtitles: totalSubtitles > 0,
    };
  });

  return items.sort(compareAuditItems);
}

export function findRedundantCachedSubtitles(
  items: SubtitleAuditItem[],
): Array<{ driveFileId: string; track: SubtitleTrack }> {
  const redundant: Array<{ driveFileId: string; track: SubtitleTrack }> = [];
  for (const item of items) {
    if (!item.driveSubtitles.length || !item.onlineSubtitles.length) continue;
    const driveLangs = new Set(
      item.driveSubtitles
        .map((s) => (s.lang ?? '').trim().toLowerCase())
        .filter((lang) => lang && lang !== 'und'),
    );
    if (!driveLangs.size) continue;
    for (const track of item.onlineSubtitles) {
      const lang = (track.lang ?? '').trim().toLowerCase();
      if (lang && lang !== 'und' && driveLangs.has(lang)) {
        redundant.push({ driveFileId: item.movie.drive_file_id, track });
      }
    }
  }
  return redundant;
}
