import { describe, expect, it } from 'vitest';
import type { Movie, Progress } from '../src/api.ts';
import {
  formatEpisodeCode,
  formatYearRange,
  getContinueWatching,
  getNextSeriesEpisode,
  getUpNext,
  groupBrowseItems,
  sortEpisodes,
  sortMoviesChronologically,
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
    subtitle_file_id: overrides.subtitle_file_id ?? null,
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
});
