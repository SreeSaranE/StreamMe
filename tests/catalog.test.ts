import { describe, expect, it } from 'vitest';
import { resolveFolderIcon } from '../shared/folder-icons.ts';
import { posterSrc, type Movie, type Progress, type SeriesMeta } from '../src/api.ts';
import {
  buildSubtitleAudit,
  filterAndSortBrowseItems,
  findRedundantCachedSubtitles,
  formatEpisodeCode,
  formatSeasonLabel,
  formatYearRange,
  getContinueWatching,
  getLibraryStats,
  getMyListItems,
  getNextSeriesEpisode,
  getRecentlyAdded,
  getSeriesHistoryEpisodes,
  getUpNext,
  groupBrowseItems,
  groupCompletedDownloads,
  groupHistoryItems,
  hydrateSeriesMetadata,
  isGroupFavorited,
  sortEpisodes,
  sortMoviesChronologically,
  sortSeasons,
} from '../src/catalog.ts';

function makeMovie(overrides: Partial<Movie>): Movie {
  return {
    drive_file_id: overrides.drive_file_id ?? 'id',
    name: overrides.name ?? 'Movie.mp4',
    title: overrides.title ?? 'Movie',
    year: overrides.year ?? null,
    folder: overrides.folder ?? 'Movies',
    mime_type: overrides.mime_type ?? 'video/mp4',
    size: overrides.size ?? 100,
    duration_seconds: overrides.duration_seconds ?? 6000,
    poster_file_id: overrides.poster_file_id ?? null,
    poster_mime_type: overrides.poster_mime_type ?? null,
    poster_url: overrides.poster_url ?? null,
    overview: overrides.overview ?? null,
    subtitles: overrides.subtitles ?? null,
    kind: overrides.kind ?? 'movie',
    collection_name: overrides.collection_name ?? null,
    series_name: overrides.series_name ?? null,
    season: overrides.season ?? null,
    episode: overrides.episode ?? null,
    episode_title: overrides.episode_title ?? null,
    series_poster_url: overrides.series_poster_url ?? null,
    series_overview: overrides.series_overview ?? null,
    added_at: overrides.added_at ?? '2026-01-01T00:00:00Z',
    synced_at: overrides.synced_at ?? '2026-01-01T00:00:00Z',
  };
}

function makeProgress(id: string, updated_at: string, completed = false): Progress {
  return {
    drive_file_id: id,
    position_seconds: completed ? 100 : 50,
    duration_seconds: 100,
    completed,
    updated_at,
  };
}

describe('catalog helpers', () => {
  it('formats episode codes and year ranges', () => {
    expect(formatEpisodeCode(1, 2)).toBe('S01E02');
    expect(formatEpisodeCode(2, null)).toBe('S02');
    expect(formatEpisodeCode(null, 5)).toBe('E05');
    expect(formatEpisodeCode(null, null)).toBe('');
    expect(formatYearRange([makeMovie({ year: 2019 }), makeMovie({ year: 2010 })])).toBe('2010–2019');
    expect(formatYearRange([makeMovie({ year: 2016 })])).toBe('2016');
    expect(formatYearRange([makeMovie({ year: null })])).toBe('');
  });

  it('sorts movies chronologically and episodes by season/episode', () => {
    const movies = [
      makeMovie({ drive_file_id: '3', title: 'Part 3', year: 2019 }),
      makeMovie({ drive_file_id: 'u', title: 'Unknown', year: null }),
      makeMovie({ drive_file_id: '1', title: 'Part 1', year: 2010 }),
      makeMovie({ drive_file_id: '2', title: 'Part 2', year: 2014 }),
    ];
    expect(sortMoviesChronologically(movies).map((m) => m.drive_file_id)).toEqual(['1', '2', '3', 'u']);

    const eps = [
      makeMovie({ drive_file_id: 's2e1', kind: 'episode', season: 2, episode: 1 }),
      makeMovie({ drive_file_id: 's1e2', kind: 'episode', season: 1, episode: 2 }),
      makeMovie({ drive_file_id: 's1e1', kind: 'episode', season: 1, episode: 1 }),
    ];
    expect(sortEpisodes(eps).map((e) => e.drive_file_id)).toEqual(['s1e1', 's1e2', 's2e1']);
  });

  it('collapses 2+ movie collections and series, keeps single-movie subfolders flat', () => {
    const items = groupBrowseItems([
      makeMovie({ drive_file_id: 'h2', title: 'HTTYD 2', year: 2014, collection_name: 'How to Train Your Dragon' }),
      makeMovie({ drive_file_id: 'h1', title: 'HTTYD', year: 2010, collection_name: 'How to Train Your Dragon', poster_url: 'https://img/h1.jpg' }),
      makeMovie({ drive_file_id: 'solo', title: 'Arrival', year: 2016, collection_name: 'Arrival (2016)' }),
      makeMovie({ drive_file_id: 'e2', title: 'Ep 2', kind: 'episode', series_name: 'Dark', season: 1, episode: 2, folder: 'Series' }),
      makeMovie({ drive_file_id: 'e1', title: 'Ep 1', kind: 'episode', series_name: 'Dark', season: 1, episode: 1, folder: 'Series', series_poster_url: 'https://img/dark.jpg', series_overview: 'Time travel.' }),
      makeMovie({ drive_file_id: 'e3', title: 'Ep 1', kind: 'episode', series_name: 'Dark', season: 2, episode: 1, folder: 'Series' }),
    ]);

    expect(items.map((i) => i.kind === 'movie' ? `movie:${i.movie.title}` : `${i.kind}:${i.name}`)).toEqual([
      'movie:Arrival',
      'series:Dark',
      'collection:How to Train Your Dragon',
    ]);

    const col = items.find((i) => i.kind === 'collection')!;
    if (col.kind === 'collection') {
      expect(col.movies.map((m) => m.drive_file_id)).toEqual(['h1', 'h2']);
      expect(col.posterMovie.drive_file_id).toBe('h1');
    }

    const ser = items.find((i) => i.kind === 'series')!;
    if (ser.kind === 'series') {
      expect(ser.seasons).toEqual([1, 2]);
      expect(ser.episodes.map((e) => e.drive_file_id)).toEqual(['e1', 'e2', 'e3']);
      expect(ser.overview).toBe('Time travel.');
      expect(ser.posterMovie.drive_file_id).toBe('e1');
    }
  });

  it('deduplicates continue watching per series to the latest in-progress episode', () => {
    const m1 = makeMovie({ drive_file_id: 'm1', title: 'Film' });
    const e1 = makeMovie({ drive_file_id: 'e1', kind: 'episode', series_name: 'Dark', season: 1, episode: 1 });
    const e2 = makeMovie({ drive_file_id: 'e2', kind: 'episode', series_name: 'Dark', season: 1, episode: 2 });
    const e3 = makeMovie({ drive_file_id: 'e3', kind: 'episode', series_name: 'Dark', season: 1, episode: 3 });
    const progress = {
      e1: makeProgress('e1', '2026-01-01T01:00:00Z', false),
      e2: makeProgress('e2', '2026-01-01T03:00:00Z', false),
      e3: makeProgress('e3', '2026-01-01T04:00:00Z', true),
      m1: makeProgress('m1', '2026-01-01T02:00:00Z', false),
    };
    expect(getContinueWatching([m1, e1, e2, e3], progress).map((m) => m.drive_file_id)).toEqual(['e2', 'm1']);
  });

  it('queues next episode across seasons and next movie in a collection chronologically', () => {
    const e1 = makeMovie({ drive_file_id: 's1e1', kind: 'episode', series_name: 'Dark', season: 1, episode: 1, folder: 'Series' });
    const e2 = makeMovie({ drive_file_id: 's1e2', kind: 'episode', series_name: 'Dark', season: 1, episode: 2, folder: 'Series' });
    const e3 = makeMovie({ drive_file_id: 's2e1', kind: 'episode', series_name: 'Dark', season: 2, episode: 1, folder: 'Series' });
    const c1 = makeMovie({ drive_file_id: 'c1', title: 'Part 1', year: 2010, collection_name: 'HTTYD', folder: 'Movies' });
    const c2 = makeMovie({ drive_file_id: 'c2', title: 'Part 2', year: 2014, collection_name: 'HTTYD', folder: 'Movies' });
    const other = makeMovie({ drive_file_id: 'o', title: 'Other', year: 2020, folder: 'Movies' });
    const all = [e3, e1, e2, c2, other, c1];

    expect(getUpNext(e2, all).map((m) => m.drive_file_id)).toEqual(['s2e1']);
    expect(getUpNext(c1, all).map((m) => m.drive_file_id)).toEqual(['c2', 'o']);
  });

  it('picks next series episode from in-progress, then after completed, else first', () => {
    const e1 = makeMovie({ drive_file_id: 'e1', kind: 'episode', series_name: 'Dark', season: 1, episode: 1 });
    const e2 = makeMovie({ drive_file_id: 'e2', kind: 'episode', series_name: 'Dark', season: 1, episode: 2 });
    const e3 = makeMovie({ drive_file_id: 'e3', kind: 'episode', series_name: 'Dark', season: 1, episode: 3 });

    expect(getNextSeriesEpisode([e3, e1, e2], {})?.drive_file_id).toBe('e1');
    expect(getNextSeriesEpisode([e3, e1, e2], {
      e1: makeProgress('e1', '2026-01-01T01:00:00Z', true),
    })?.drive_file_id).toBe('e2');
    expect(getNextSeriesEpisode([e3, e1, e2], {
      e1: makeProgress('e1', '2026-01-01T01:00:00Z', true),
      e3: makeProgress('e3', '2026-01-01T02:00:00Z', false),
    })?.drive_file_id).toBe('e3');
  });

  it('checks group favorites and builds collapsed My List items', () => {
    const solo = makeMovie({ drive_file_id: 'solo', title: 'Arrival' });
    const e1 = makeMovie({ drive_file_id: 'e1', title: 'Ep 1', kind: 'episode', series_name: 'Dark', season: 1, episode: 1 });
    const e2 = makeMovie({ drive_file_id: 'e2', title: 'Ep 2', kind: 'episode', series_name: 'Dark', season: 1, episode: 2 });
    const c1 = makeMovie({ drive_file_id: 'c1', title: 'Dune 1', year: 2021, collection_name: 'Dune' });
    const c2 = makeMovie({ drive_file_id: 'c2', title: 'Dune 2', year: 2024, collection_name: 'Dune' });
    const s1 = makeMovie({ drive_file_id: 's1', title: 'Ep A', kind: 'episode', series_name: 'Severance', season: 1, episode: 1 });
    const s2 = makeMovie({ drive_file_id: 's2', title: 'Ep B', kind: 'episode', series_name: 'Severance', season: 1, episode: 2 });
    const all = [solo, e1, e2, c1, c2, s1, s2];

    expect(isGroupFavorited([], new Set())).toBe(false);
    expect(isGroupFavorited([e1, e2], new Set(['e1']))).toBe(false);
    expect(isGroupFavorited([e1, e2], new Set(['e1', 'e2']))).toBe(true);

    const favs = new Set(['solo', 'e1', 'e2', 'c1', 'c2', 's2']);
    const list = getMyListItems(all, favs);
    expect(
      list.map((i) => (i.kind === 'movie' ? `movie:${i.movie.drive_file_id}` : `${i.kind}:${i.name}`)),
    ).toEqual(['movie:solo', 'series:Dark', 'collection:Dune', 'movie:s2']);

    // Partial collection falls back to individual movie entry.
    const partialCol = getMyListItems([c1, c2], new Set(['c2']));
    expect(partialCol.map((i) => (i.kind === 'movie' ? i.movie.drive_file_id : i.name))).toEqual(['c2']);
  });

  it('filters unwatched and sorts browse items by title, recent, and year', () => {
    const mA = makeMovie({ drive_file_id: 'a', title: 'Alpha', year: 2010, added_at: '2026-01-01T00:00:00Z' });
    const mB = makeMovie({ drive_file_id: 'b', title: 'Beta', year: 2024, added_at: '2026-03-01T00:00:00Z' });
    const mC = makeMovie({ drive_file_id: 'c', title: 'Gamma', year: null, added_at: '2026-02-01T00:00:00Z' });
    const grouped = groupBrowseItems([mA, mB, mC]);
    const progress = { b: makeProgress('b', '2026-03-02T00:00:00Z', true) };

    expect(
      filterAndSortBrowseItems(grouped, { sort: 'title', filter: 'all', progress }).map((i) =>
        i.kind === 'movie' ? i.movie.drive_file_id : i.name,
      ),
    ).toEqual(['a', 'b', 'c']);
    expect(
      filterAndSortBrowseItems(grouped, { sort: 'recent', filter: 'all', progress }).map((i) =>
        i.kind === 'movie' ? i.movie.drive_file_id : i.name,
      ),
    ).toEqual(['b', 'c', 'a']);
    expect(
      filterAndSortBrowseItems(grouped, { sort: 'year', filter: 'all', progress }).map((i) =>
        i.kind === 'movie' ? i.movie.drive_file_id : i.name,
      ),
    ).toEqual(['b', 'a', 'c']);
    expect(
      filterAndSortBrowseItems(grouped, { sort: 'recent', filter: 'unwatched', progress }).map((i) =>
        i.kind === 'movie' ? i.movie.drive_file_id : i.name,
      ),
    ).toEqual(['c', 'a']);
    expect(
      getRecentlyAdded([mA, mB, mC], 2).map((i) =>
        i.kind === 'movie' ? i.movie.drive_file_id : i.name,
      ),
    ).toEqual(['b', 'c']);
    expect(
      getRecentlyAdded([mA, mB, mC], 2, { filter: 'unwatched', progress }).map((i) =>
        i.kind === 'movie' ? i.movie.drive_file_id : i.name,
      ),
    ).toEqual(['c', 'a']);
  });

  it('handles Extra (season 0) labels, sorting, grouping, and next-episode logic', () => {
    expect(formatSeasonLabel(1)).toBe('Season 1');
    expect(formatSeasonLabel(0)).toBe('Extra');
    expect(formatEpisodeCode(0, null)).toBe('Extra');
    expect(formatEpisodeCode(0, 1)).toBe('Extra 01');
    expect(sortSeasons([0, 2, 1])).toEqual([1, 2, 0]);

    const s1e1 = makeMovie({ drive_file_id: 's1e1', title: 'Ep 1', kind: 'episode', series_name: 'Ben 10', season: 1, episode: 1 });
    const s1e2 = makeMovie({ drive_file_id: 's1e2', title: 'Ep 2', kind: 'episode', series_name: 'Ben 10', season: 1, episode: 2 });
    const s2e1 = makeMovie({ drive_file_id: 's2e1', title: 'Ep 1', kind: 'episode', series_name: 'Ben 10', season: 2, episode: 1 });
    const exNum = makeMovie({ drive_file_id: 'ex1', title: 'OVA', kind: 'episode', series_name: 'Ben 10', season: 0, episode: 1 });
    const exB = makeMovie({ drive_file_id: 'exB', title: 'Race Against Time', kind: 'episode', series_name: 'Ben 10', season: 0, episode: null });
    const exA = makeMovie({ drive_file_id: 'exA', title: 'Destroy All Aliens', kind: 'episode', series_name: 'Ben 10', season: 0, episode: null });

    const all = [exB, s2e1, exA, s1e2, exNum, s1e1];
    expect(sortEpisodes(all).map((e) => e.drive_file_id)).toEqual([
      's1e1',
      's1e2',
      's2e1',
      'ex1',
      'exA',
      'exB',
    ]);

    const grouped = groupBrowseItems(all);
    const ser = grouped.find((i) => i.kind === 'series');
    expect(ser?.kind).toBe('series');
    if (ser?.kind === 'series') {
      expect(ser.seasons).toEqual([1, 2, 0]);
    }

    // Defaults to S01E01 even with extras present.
    expect(getNextSeriesEpisode(all, {})?.drive_file_id).toBe('s1e1');
    // Resumes an in-progress extra.
    expect(
      getNextSeriesEpisode(all, {
        exA: makeProgress('exA', '2026-01-01T02:00:00Z', false),
        s1e1: makeProgress('s1e1', '2026-01-01T01:00:00Z', true),
      })?.drive_file_id,
    ).toBe('exA');
    // Completing an extra movie mid-season still advances regular episodes.
    expect(
      getNextSeriesEpisode(all, {
        s1e1: makeProgress('s1e1', '2026-01-01T01:00:00Z', true),
        exA: makeProgress('exA', '2026-01-01T02:00:00Z', true),
      })?.drive_file_id,
    ).toBe('s1e2');
  });

  it('hydrates series metadata onto episodes while preserving custom extra posters and overviews', () => {
    const movie = makeMovie({
      drive_file_id: 'm1',
      title: 'Inception',
      kind: 'movie',
      poster_url: 'https://img/inception.jpg',
      overview: 'Dreams.',
    });
    const regularEp = makeMovie({
      drive_file_id: 'e1',
      title: 'Episode 1',
      kind: 'episode',
      series_name: '  Family Guy ',
      season: 1,
      episode: 1,
    });
    const extraMovie = makeMovie({
      drive_file_id: 'x1',
      title: 'Blue Harvest',
      kind: 'episode',
      series_name: 'family guy',
      season: 0,
      poster_url: 'https://img/blue-harvest.jpg',
      overview: 'Star Wars parody.',
    });
    const orphanEp = makeMovie({
      drive_file_id: 'o1',
      title: 'Episode 1',
      kind: 'episode',
      series_name: 'Unknown Show',
      season: 1,
      episode: 1,
    });
    const input = [movie, regularEp, extraMovie, orphanEp];

    expect(hydrateSeriesMetadata(input, [])).toBe(input);

    const seriesList: SeriesMeta[] = [
      {
        series_key: 'family guy',
        poster_url: 'https://img/family-guy.jpg',
        overview: 'Griffin family.',
      },
    ];
    const [hMovie, hReg, hExtra, hOrphan] = hydrateSeriesMetadata(input, seriesList);

    expect(hMovie).toBe(movie);
    expect(hOrphan).toBe(orphanEp);
    expect(hReg.series_poster_url).toBe('https://img/family-guy.jpg');
    expect(hReg.series_overview).toBe('Griffin family.');
    expect(posterSrc(hReg)).toBe('https://img/family-guy.jpg');

    expect(hExtra.poster_url).toBe('https://img/blue-harvest.jpg');
    expect(hExtra.overview).toBe('Star Wars parody.');
    expect(hExtra.series_poster_url).toBe('https://img/family-guy.jpg');
    expect(hExtra.series_overview).toBe('Griffin family.');
    expect(posterSrc(hExtra)).toBe('https://img/blue-harvest.jpg');
  });

  it('groups watch history by series and orders series/episodes most recently watched first', () => {
    const m1 = makeMovie({ drive_file_id: 'm1', title: 'Inception' });
    const d1 = makeMovie({
      drive_file_id: 'd1',
      title: 'Ep 1',
      kind: 'episode',
      series_name: 'Dark',
      season: 1,
      episode: 1,
    });
    const d2 = makeMovie({
      drive_file_id: 'd2',
      title: 'Ep 2',
      kind: 'episode',
      series_name: ' dark ',
      season: 1,
      episode: 2,
      series_poster_url: 'https://img/dark.jpg',
    });
    const d3 = makeMovie({
      drive_file_id: 'd3',
      title: 'Ep 3',
      kind: 'episode',
      series_name: 'Dark',
      season: 1,
      episode: 3,
    });
    const soloEp = makeMovie({
      drive_file_id: 's1',
      title: 'Pilot',
      kind: 'episode',
      series_name: 'Severance',
      season: 1,
      episode: 1,
    });
    const ungroupedEp = makeMovie({
      drive_file_id: 'u1',
      title: 'Standalone Ep',
      kind: 'episode',
      series_name: null,
    });

    const progress: Record<string, Progress> = {
      d1: makeProgress('d1', '2026-01-01T01:00:00Z', true),
      d2: makeProgress('d2', '2026-01-01T03:00:00Z', false),
      d3: makeProgress('d3', '2026-01-01T03:00:00Z', true), // tie broken by episode order
      m1: makeProgress('m1', '2026-01-01T02:00:00Z', true),
      s1: makeProgress('s1', '2026-01-01T00:30:00Z', false),
      u1: makeProgress('u1', '2026-01-01T01:30:00Z', false),
    };

    const grouped = groupHistoryItems([m1, d1, d2, d3, soloEp, ungroupedEp], progress);
    expect(
      grouped.map((g) => (g.kind === 'series' ? `series:${g.name}` : `movie:${g.movie.drive_file_id}`)),
    ).toEqual(['series:Dark', 'movie:m1', 'movie:u1', 'series:Severance']);

    const dark = grouped[0];
    expect(dark.kind).toBe('series');
    if (dark.kind === 'series') {
      expect(dark.episodes.map((e) => e.drive_file_id)).toEqual(['d2', 'd3', 'd1']);
      expect(dark.latestEpisode.drive_file_id).toBe('d2');
      expect(dark.latestUpdatedAt).toBe('2026-01-01T03:00:00Z');
      expect(dark.posterMovie.drive_file_id).toBe('d2');
    }

    expect(
      getSeriesHistoryEpisodes([m1, d1, d2, d3, soloEp], progress, 'DARK').map((e) => e.drive_file_id),
    ).toEqual(['d2', 'd3', 'd1']);
    expect(getSeriesHistoryEpisodes([m1, d1], progress, '')).toEqual([]);
  });

  it('groups completed downloads by series and season with offline poster preference', () => {
    const mk = (
      id: string,
      overrides: Partial<Movie>,
      meta?: { posterUri?: string | null; completedAt?: string; createdAt?: string },
    ) => ({
      id,
      movie: makeMovie({ drive_file_id: id, ...overrides }),
      posterUri: meta?.posterUri ?? null,
      completedAt: meta?.completedAt,
      createdAt: meta?.createdAt,
    });

    const records = [
      mk('m1', { title: 'Arrival' }, { completedAt: '2026-01-02T00:00:00Z' }),
      mk(
        'd-extra',
        { title: 'Special', kind: 'episode', series_name: 'Dark', season: 0, episode: 1 },
        { completedAt: '2026-01-01T04:00:00Z' },
      ),
      mk(
        'd-null',
        { title: 'Bonus', kind: 'episode', series_name: 'Dark', season: null, episode: 1 },
        { completedAt: '2026-01-01T03:00:00Z' },
      ),
      mk(
        'd-s2e1',
        { title: 'S2 Ep 1', kind: 'episode', series_name: 'dark', season: 2, episode: 1 },
        { posterUri: 'file:///dark-poster.jpg', completedAt: '2026-01-03T00:00:00Z' },
      ),
      mk(
        'd-s1e2',
        {
          title: 'S1 Ep 2',
          kind: 'episode',
          series_name: 'Dark',
          season: 1,
          episode: 2,
          poster_url: 'https://img/dark.jpg',
        },
        { completedAt: '2026-01-01T02:00:00Z' },
      ),
      mk(
        'd-s1e1',
        { title: 'S1 Ep 1', kind: 'episode', series_name: 'Dark', season: 1, episode: 1 },
        { completedAt: '2026-01-01T01:00:00Z' },
      ),
      mk(
        'n-2',
        { title: 'Part B', kind: 'episode', series_name: 'NoSeasonShow', season: null, episode: 2 },
        { createdAt: '2026-01-01T00:00:00Z' },
      ),
      mk(
        'n-1',
        { title: 'Part A', kind: 'episode', series_name: 'NoSeasonShow', season: null, episode: 1 },
        { createdAt: '2026-01-01T00:30:00Z' },
      ),
    ];

    const grouped = groupCompletedDownloads(records);
    expect(
      grouped.map((g) => (g.kind === 'series' ? `series:${g.name}` : `movie:${g.item.id}`)),
    ).toEqual(['series:Dark', 'movie:m1', 'series:NoSeasonShow']);

    const dark = grouped[0];
    expect(dark.kind).toBe('series');
    if (dark.kind === 'series') {
      expect(dark.hasSeasonInfo).toBe(true);
      expect(dark.posterItem.id).toBe('d-s2e1');
      expect(dark.latestTimestamp).toBe('2026-01-03T00:00:00Z');
      expect(dark.seasons.map((s) => s.label)).toEqual(['Season 1', 'Season 2', 'Other', 'Extra']);
      expect(dark.seasons[0].episodes.map((r) => r.id)).toEqual(['d-s1e1', 'd-s1e2']);
      expect(dark.seasons[1].episodes.map((r) => r.id)).toEqual(['d-s2e1']);
      expect(dark.seasons[2].episodes.map((r) => r.id)).toEqual(['d-null']);
      expect(dark.seasons[3].episodes.map((r) => r.id)).toEqual(['d-extra']);
    }

    const noSeason = grouped[2];
    expect(noSeason.kind).toBe('series');
    if (noSeason.kind === 'series') {
      expect(noSeason.hasSeasonInfo).toBe(false);
      expect(noSeason.seasons).toHaveLength(1);
      expect(noSeason.seasons[0].label).toBe('');
      expect(noSeason.seasons[0].episodes.map((r) => r.id)).toEqual(['n-1', 'n-2']);
    }
  });

  it('resolves default folder icons for known library and common folder names', () => {
    expect(resolveFolderIcon('Animated')).toBe('animated');
    expect(resolveFolderIcon('Anime')).toBe('anime');
    expect(resolveFolderIcon('Cartoon')).toBe('cartoon');
    expect(resolveFolderIcon('Hollywood')).toBe('hollywood');
    expect(resolveFolderIcon('Kollywood')).toBe('regional');
    expect(resolveFolderIcon('Series')).toBe('series');

    expect(resolveFolderIcon('Music')).toBe('music');
    expect(resolveFolderIcon('Music Vid')).toBe('musicVideo');
    expect(resolveFolderIcon('Music Videos')).toBe('musicVideo');
    expect(resolveFolderIcon('Movies')).toBe('movies');
    expect(resolveFolderIcon('Documentaries')).toBe('documentary');
    expect(resolveFolderIcon('Stand-up')).toBe('comedy');
    expect(resolveFolderIcon('Podcasts')).toBe('comedy');
    expect(resolveFolderIcon('Sports')).toBe('sports');
    expect(resolveFolderIcon('Gaming')).toBe('gaming');
    expect(resolveFolderIcon('Tutorials')).toBe('education');
    expect(resolveFolderIcon('Horror')).toBe('horror');
    expect(resolveFolderIcon('Sci-Fi')).toBe('scifi');
    expect(resolveFolderIcon('Shorts')).toBe('clips');
    expect(resolveFolderIcon('Family')).toBe('family');

    expect(resolveFolderIcon('Music_Videos')).toBe('musicVideo');
    expect(resolveFolderIcon('Music Videos 4K')).toBe('musicVideo');
    expect(resolveFolderIcon('Hollywood (4K)')).toBe('hollywood');
    expect(resolveFolderIcon('Anime Series')).toBe('anime');
    expect(resolveFolderIcon('Animated Movies')).toBe('animated');
    expect(resolveFolderIcon('Tamil Movies')).toBe('regional');
    expect(resolveFolderIcon('Web-Series')).toBe('series');

    expect(resolveFolderIcon('Random Stuff')).toBe('folder');
    expect(resolveFolderIcon('   ')).toBe('folder');
  });

  it('computes library stats for movies, series, episodes, and extras', () => {
    expect(getLibraryStats([])).toEqual({
      movieCount: 0,
      seriesCount: 0,
      episodeCount: 0,
      extraCount: 0,
      totalVideos: 0,
    });

    const movies: Movie[] = [
      makeMovie({ drive_file_id: 'm1', title: 'Arrival', kind: 'movie' }),
      makeMovie({ drive_file_id: 'm2', title: 'Dune', kind: 'movie' }),
      makeMovie({ drive_file_id: 'e1', title: 'S1E1', kind: 'episode', series_name: 'Dark', season: 1, episode: 1 }),
      makeMovie({ drive_file_id: 'e2', title: 'S1E2', kind: 'episode', series_name: 'dark', season: 1, episode: 2 }),
      makeMovie({ drive_file_id: 'e3', title: 'Extra', kind: 'episode', series_name: 'Dark', season: 0, episode: 1 }),
      makeMovie({ drive_file_id: 'e4', title: 'Pilot', kind: 'episode', series_name: 'Severance', season: 1, episode: 1 }),
    ];

    expect(getLibraryStats(movies)).toEqual({
      movieCount: 2,
      seriesCount: 2,
      episodeCount: 4,
      extraCount: 1,
      totalVideos: 6,
    });
  });

  it('builds subtitle audit combining Drive sidecars and cached online tracks', () => {
    const movies: Movie[] = [
      makeMovie({
        drive_file_id: 'm1',
        title: 'Dune',
        year: 2021,
        folder: 'Hollywood',
        subtitles: [{ id: 'sub-drive-1', lang: 'en', label: 'English' }],
      }),
      makeMovie({
        drive_file_id: 'm2',
        title: 'Arrival',
        year: 2016,
        folder: 'Hollywood',
      }),
      makeMovie({
        drive_file_id: 'e2',
        title: 'Dark S01E02',
        kind: 'episode',
        series_name: 'Dark',
        season: 1,
        episode: 2,
        episode_title: 'Lies',
      }),
      makeMovie({
        drive_file_id: 'e1',
        title: 'Dark S01E01',
        kind: 'episode',
        series_name: 'Dark',
        season: 1,
        episode: 1,
        episode_title: 'Secrets',
      }),
      makeMovie({
        drive_file_id: 'e0',
        title: 'Standalone Ep',
        kind: 'episode',
        series_name: null,
        season: 1,
        episode: 1,
      }),
    ];

    const audit = buildSubtitleAudit(movies, {
      e1: [
        {
          id: 'online:uuid-1',
          cacheId: 'uuid-1',
          lang: 'en',
          label: 'English',
          source: 'online',
          provider: 'subdl',
        },
      ],
    });

    expect(audit.map((a) => a.movie.drive_file_id)).toEqual(['m2', 'e1', 'e2', 'm1', 'e0']);

    const arrival = audit[0];
    expect(arrival.hasSubtitles).toBe(false);
    expect(arrival.subtitle).toBe('2016 · Hollywood');

    const dark1 = audit[1];
    expect(dark1.displayTitle).toBe('Dark');
    expect(dark1.subtitle).toBe('S01E01 · Secrets');
    expect(dark1.hasSubtitles).toBe(true);
    expect(dark1.onlineSubtitles).toHaveLength(1);
    expect(dark1.totalSubtitles).toBe(1);

    const dune = audit[3];
    expect(dune.hasSubtitles).toBe(true);
    expect(dune.driveSubtitles).toHaveLength(1);

    const standalone = audit[4];
    expect(standalone.displayTitle).toBe('Standalone Ep');
    expect(standalone.subtitle).toBe('S01E01');
  });

  it('finds redundant cached online subtitles matching a Drive sidecar language', () => {
    const movies: Movie[] = [
      makeMovie({
        drive_file_id: 'm1',
        title: 'Both EN',
        subtitles: [{ id: 'd-en', lang: 'EN', label: 'English' }],
      }),
      makeMovie({
        drive_file_id: 'm2',
        title: 'Different Lang',
        subtitles: [{ id: 'd-hi', lang: 'hi', label: 'Hindi' }],
      }),
      makeMovie({
        drive_file_id: 'm3',
        title: 'Unknown Lang',
        subtitles: [{ id: 'd-und', lang: 'und', label: 'Unknown' }],
      }),
      makeMovie({
        drive_file_id: 'm4',
        title: 'Only Online',
      }),
    ];

    const audit = buildSubtitleAudit(movies, {
      m1: [
        { id: 'online:1', cacheId: '1', lang: 'en', label: 'English', source: 'online', provider: 'subdl' },
        { id: 'online:2', cacheId: '2', lang: 'ta', label: 'Tamil', source: 'online', provider: 'subdl' },
      ],
      m2: [{ id: 'online:3', cacheId: '3', lang: 'en', label: 'English', source: 'online', provider: 'subdl' }],
      m3: [{ id: 'online:4', cacheId: '4', lang: 'und', label: 'Unknown', source: 'online', provider: 'subdl' }],
      m4: [{ id: 'online:5', cacheId: '5', lang: 'en', label: 'English', source: 'online', provider: 'subdl' }],
    });

    const redundant = findRedundantCachedSubtitles(audit);
    expect(redundant.map((r) => `${r.driveFileId}:${r.track.id}`)).toEqual(['m1:online:1']);
  });
});
