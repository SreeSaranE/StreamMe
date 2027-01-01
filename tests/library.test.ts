import { describe, expect, it } from 'vitest';
import {
  buildMoviesFromFlatDriveList,
  buildTmdbRequest,
  chunkRows,
  fetchAllRows,
  FOLDER_MIME,
  getMissingAvailableIds,
  hasMovieChanged,
  hasSeriesChanged,
  normalizeSeriesKey,
  parseEpisode,
  parseTitle,
  parseTrackMeta,
  pickTmdbMatch,
  shouldLookupTmdbMovie,
  shouldLookupTmdbSeries,
  TMDB_IMAGE_BASE,
  toMovies,
} from '../supabase/functions/media/library.ts';
import {
  computeScrubPosition,
  formatDuration,
  formatNativeAudioLabel,
  formatTime,
  getTapSkipZone,
  initialAudioSyncState,
  isInternalAudioPause,
  isPlayerBuffering,
  isTouchPointer,
  lockLandscapeOrientation,
  onAudioError,
  onAudioReady,
  onAudioWaiting,
  onSelectDefaultAudio,
  onSelectSidecarAudio,
  onTogglePlayWhileAudioBuffering,
  resolveSubtitles,
  resolveVideoSurfaceTap,
  resumeAt,
  shouldLockLandscapeOnFullscreen,
  shouldShowUpNextPrompt,
  srtToVtt,
  stepVolume,
  unlockScreenOrientation,
} from '../src/playback.ts';
import { DEFAULT_PREFERENCES, resolveTheme } from '../src/preferences.ts';
import { buildGoogleFontsUrl, FONT_CONFIG } from '../src/typography.ts';

describe('parseTitle', () => {
  it.each([
    ['The.Matrix.1999.1080p.BluRay.x264.mkv', 'The Matrix', 1999],
    ['Arrival (2016).mp4', 'Arrival', 2016],
    ['2001 A Space Odyssey 1968.mp4', '2001 A Space Odyssey', 1968],
    ['1917.mp4', '1917', null],
    ['home_video.mov', 'home video', null],
  ])('%s', (name, title, year) => expect(parseTitle(name)).toEqual({ title, year }));
});

describe('toMovies', () => {
  it('attaches sidecar poster and preferred subtitle, skips non-videos', () => {
    const file = (id: string, name: string, mimeType = 'application/octet-stream', size = '10') => ({ id, name, mimeType, size });
    const movies = toMovies([
      file('v', 'Up (2009).mp4', 'video/mp4'),
      file('p', 'Up (2009).png', 'image/png'),
      file('fr', 'Up (2009).fr.srt'),
      file('en', 'Up (2009).en.srt'),
      file('ensdh', 'Up (2009).en.sdh.srt'),
      file('fr2', 'Up (2009).fra.srt'),
      file('a1', 'Up (2009).hi.m4a', 'video/mp4', '500'),
      file('a2', 'Up (2009).ja.opus', 'audio/ogg', '400'),
      file('a0', 'Up (2009).es.mp3', 'audio/mpeg', '0'),
      file('x', 'notes.txt', 'text/plain'),
    ], 'Kids');
    expect(movies).toHaveLength(1);
    expect(movies[0]).toMatchObject({
      drive_file_id: 'v',
      poster_file_id: 'p',
      poster_mime_type: 'image/png',
      folder: 'Kids',
    });
    expect(movies[0].subtitles).toEqual([
      { id: 'en', lang: 'en', label: 'English' },
      { id: 'ensdh', lang: 'en', label: 'English (SDH)' },
      { id: 'fr', lang: 'fr', label: 'French' },
      { id: 'fr2', lang: 'fr', label: 'French 2' },
    ]);
    expect(movies[0].audio_tracks).toEqual([
      { id: 'a1', lang: 'hi', label: 'Hindi', mime_type: 'audio/mp4', size: 500 },
      { id: 'a2', lang: 'ja', label: 'Japanese', mime_type: 'audio/ogg', size: 400 },
    ]);
  });

  it('parses track metadata suffixes and qualifiers', () => {
    expect(parseTrackMeta('', 'Subtitles')).toEqual({ lang: 'und', label: 'Subtitles' });
    expect(parseTrackMeta('eng.forced', 'Subtitles')).toEqual({ lang: 'en', label: 'English (Forced)' });
    expect(parseTrackMeta('commentary', 'Alternate Audio')).toEqual({ lang: 'und', label: 'Commentary' });
  });

  it('parses collection subfolders and web series episodes', () => {
    const file = (id: string, name: string, mimeType = 'video/mp4', size = '100') => ({ id, name, mimeType, size });

    const collection = toMovies(
      [file('m1', 'HTTYD (2010).mp4')],
      'Movies',
      ['How to Train Your Dragon'],
    );
    expect(collection[0]).toMatchObject({
      kind: 'movie',
      folder: 'Movies',
      collection_name: 'How to Train Your Dragon',
      series_name: null,
      title: 'HTTYD',
      year: 2010,
    });

    const ep = toMovies(
      [file('e1', 'Dark.S02E03.Ghosts.1080p.WEB-DL.mp4')],
      'Series',
      ['Dark (2017)', 'Season 2'],
    );
    expect(ep[0]).toMatchObject({
      kind: 'episode',
      folder: 'Series',
      collection_name: null,
      series_name: 'Dark',
      season: 2,
      episode: 3,
      episode_title: 'Ghosts',
      title: 'Ghosts',
      year: 2017,
    });

    expect(parseEpisode('01 - Pilot.mp4', 'Series', ['Breaking Bad', 'Season 1'])).toEqual({
      series_name: 'Breaking Bad',
      year: null,
      season: 1,
      episode: 1,
      episode_title: 'Pilot',
      title: 'Pilot',
    });

    expect(parseEpisode('Arrival (2016).mp4', 'Movies', [])).toBeNull();
  });

  it('parses extra and extras folders as season 0 across cartoons, anime, and series', () => {
    expect(
      parseEpisode('Secret of the Omnitrix (2007).mp4', 'Cartoons', ['Ben 10', 'extra']),
    ).toEqual({
      series_name: 'Ben 10',
      year: null,
      season: 0,
      episode: null,
      episode_title: 'Secret of the Omnitrix (2007)',
      title: 'Secret of the Omnitrix (2007)',
    });

    expect(
      parseEpisode('01 - OVA.mp4', 'Anime', ['Attack on Titan (2013)', 'Extras']),
    ).toEqual({
      series_name: 'Attack on Titan',
      year: 2013,
      season: 0,
      episode: 1,
      episode_title: 'OVA',
      title: 'OVA',
    });

    expect(
      parseEpisode('Ben 10 S00E01 Pilot.mp4', 'Series', ['Ben 10', 'extra']),
    ).toMatchObject({ series_name: 'Ben 10', season: 0, episode: 1, title: 'Pilot' });

    expect(
      parseEpisode('Ben 10 S01E00 Special.mp4', 'Cartoons', ['Ben 10', 'extra']),
    ).toMatchObject({ series_name: 'Ben 10', season: 0, episode: 0, title: 'Special' });

    expect(
      parseEpisode('Recap.mp4', 'Anime', ['Fullmetal Alchemist', 'Season 0']),
    ).toMatchObject({ series_name: 'Fullmetal Alchemist', season: 0, episode: null, title: 'Recap' });

    expect(
      parseEpisode('300 (2006).mp4', 'Cartoons', ['Ben 10', 'extra']),
    ).toMatchObject({ season: 0, episode: null, title: '300 (2006)' });

    expect(
      parseEpisode('5 Centimeters per Second (2007).mp4', 'Anime', ['Shinkai', 'extra']),
    ).toMatchObject({ season: 0, episode: null, title: '5 Centimeters per Second (2007)' });

    expect(
      parseEpisode('300.2006.1080p.mp4', 'Cartoons', ['Ben 10', 'extra']),
    ).toMatchObject({ season: 0, episode: null, title: '300 2006' });

    expect(
      parseEpisode('Wall-E 2 (2020).mp4', 'Cartoons', ['Pixar', 'extra']),
    ).toMatchObject({ season: 0, episode: null, title: 'Wall-E 2 (2020)' });

    expect(
      parseEpisode('01. OVA.mp4', 'Anime', ['Show', 'extra']),
    ).toMatchObject({ season: 0, episode: 1, title: 'OVA' });

    expect(parseEpisode('Bonus.mp4', 'Movies', ['Extra'])).toBeNull();
  });
});

describe('playback', () => {
  it('converts SRT to VTT', () => {
    expect(srtToVtt('1\r\n00:00:01,500 --> 00:00:02,000\r\nHi, you')).toBe('WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHi, you');
  });
  it('resumes only mid-movie', () => {
    expect(resumeAt(600, 6000)).toBe(600);
    expect(resumeAt(5, 6000)).toBe(0);
    expect(resumeAt(5900, 6000)).toBe(0);
    expect(resumeAt(undefined, 6000)).toBe(0);
  });
  it('formats timestamps and durations', () => {
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3723)).toBe('1:02:03');
    expect(formatTime(-5)).toBe('0:00');
    expect(formatDuration(null)).toBe('');
    expect(formatDuration(2700)).toBe('45m');
    expect(formatDuration(6960)).toBe('1h 56m');
  });
  it('resolves subtitles with legacy fallback and formats native audio labels', () => {
    expect(resolveSubtitles({ subtitles: [] })).toEqual([]);
    expect(resolveSubtitles({ subtitle_file_id: null, subtitles: [] })).toEqual([]);
    expect(resolveSubtitles({ subtitle_file_id: 'old', subtitles: null })).toEqual([
      { id: 'old', lang: 'en', label: 'Subtitles' },
    ]);
    expect(
      resolveSubtitles({
        subtitle_file_id: 'old',
        subtitles: [{ id: 's1', lang: 'hi', label: 'Hindi' }],
      }),
    ).toEqual([{ id: 's1', lang: 'hi', label: 'Hindi' }]);
    expect(formatNativeAudioLabel('Director Commentary', 'en', 0)).toBe('Director Commentary');
    expect(formatNativeAudioLabel('', 'jpn', 1)).toBe('Japanese');
    expect(formatNativeAudioLabel('', 'tlh', 2)).toBe('TLH');
    expect(formatNativeAudioLabel('', '', 0)).toBe('Track 1');
  });
});

describe('preferences', () => {
  it('matches the chosen design defaults', () => {
    expect(DEFAULT_PREFERENCES).toMatchObject({
      themeMode: 'system',
      sidebarCollapsed: false,
      skipSeconds: 10,
      subtitleSize: 'medium',
    });
  });
  it('resolves theme mode against system preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
});

describe('tmdb helpers', () => {
  it('supports v4 Bearer tokens and v3 API keys', () => {
    const v4 = buildTmdbRequest('Arrival', 2016, 'header.payload.signature');
    expect(v4.headers.Authorization).toBe('Bearer header.payload.signature');
    expect(v4.url).toContain('query=Arrival');
    expect(v4.url).toContain('year=2016');
    expect(v4.url).not.toContain('api_key=');

    const v3 = buildTmdbRequest('Arrival', null, 'abc123key');
    expect(v3.headers.Authorization).toBeUndefined();
    expect(v3.url).toContain('api_key=abc123key');
    expect(v3.url).not.toContain('year=');

    const tv = buildTmdbRequest('Dark', 2017, 'header.payload.signature', 'tv');
    expect(tv.url).toContain('/3/search/tv?');
    expect(tv.url).toContain('query=Dark');
    expect(tv.url).toContain('first_air_date_year=2017');
  });

  it('matches TV results using first_air_date', () => {
    const match = pickTmdbMatch(
      [
        { id: 1, name: 'Dark', first_air_date: '2010-01-01', poster_path: '/wrong.jpg', overview: 'Wrong' },
        { id: 2, name: 'Dark', first_air_date: '2017-12-01', poster_path: '/dark.jpg', overview: 'Windens.' },
      ],
      2017,
    );
    expect(match).toEqual({
      tmdb_id: 2,
      poster_url: `${TMDB_IMAGE_BASE}/dark.jpg`,
      overview: 'Windens.',
    });
  });

  it('picks best TMDB match with poster and year preference', () => {
    expect(pickTmdbMatch([], 2016)).toEqual({ tmdb_id: null, poster_url: null, overview: null });

    const exact = pickTmdbMatch(
      [
        { id: 1, release_date: '2016-01-01', poster_path: null, overview: 'No poster' },
        { id: 2, release_date: '1996-05-31', poster_path: '/old.jpg', overview: 'Old movie' },
        { id: 3, release_date: '2016-11-11', poster_path: '/arrival.jpg', overview: '  First contact.  ' },
      ],
      2016,
    );
    expect(exact).toEqual({
      tmdb_id: 3,
      poster_url: `${TMDB_IMAGE_BASE}/arrival.jpg`,
      overview: 'First contact.',
    });

    const near = pickTmdbMatch(
      [
        { id: 10, release_date: '2010-01-01', poster_path: '/wrong.jpg', overview: 'Wrong' },
        { id: 11, release_date: '2017-01-10', poster_path: '/close.jpg', overview: 'Close year' },
      ],
      2016,
    );
    expect(near).toEqual({
      tmdb_id: 11,
      poster_url: `${TMDB_IMAGE_BASE}/close.jpg`,
      overview: 'Close year',
    });

    const fallback = pickTmdbMatch(
      [
        { id: 20, release_date: '2001-01-01', poster_path: null, overview: 'No art' },
        { id: 21, release_date: '2005-01-01', poster_path: '/art.jpg', overview: 'Has art' },
      ],
      null,
    );
    expect(fallback).toEqual({
      tmdb_id: 21,
      poster_url: `${TMDB_IMAGE_BASE}/art.jpg`,
      overview: 'Has art',
    });
  });
});

describe('typography', () => {
  it('builds Google Fonts URL from default and custom configs', () => {
    const familyParam = encodeURIComponent(FONT_CONFIG.family.trim()).replace(/%20/g, '+');
    expect(buildGoogleFontsUrl()).toBe(
      `https://fonts.googleapis.com/css2?family=${familyParam}:wght@400;500;600;700&display=swap`,
    );
    expect(
      buildGoogleFontsUrl({
        ...FONT_CONFIG,
        family: 'Plus Jakarta Sans',
        weights: { regular: 400, medium: 500, semibold: 600, bold: 600 },
      }),
    ).toBe('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600&display=swap');
  });
});

describe('pagination helpers', () => {
  it('stops after a single partial page', async () => {
    const ranges: Array<[number, number]> = [];
    const rows = await fetchAllRows<number>(async (from, to) => {
      ranges.push([from, to]);
      return { data: [1, 2], error: null };
    }, 5);
    expect(rows).toEqual([1, 2]);
    expect(ranges).toEqual([[0, 4]]);
  });

  it('fetches across multiple pages using inclusive ranges', async () => {
    const dataset = [10, 20, 30, 40, 50];
    const ranges: Array<[number, number]> = [];
    const rows = await fetchAllRows<number>(async (from, to) => {
      ranges.push([from, to]);
      return { data: dataset.slice(from, to + 1), error: null };
    }, 2);
    expect(rows).toEqual(dataset);
    expect(ranges).toEqual([[0, 1], [2, 3], [4, 5]]);
  });

  it('terminates cleanly when total rows are an exact multiple of pageSize', async () => {
    const dataset = [1, 2, 3, 4];
    const ranges: Array<[number, number]> = [];
    const rows = await fetchAllRows<number>(async (from, to) => {
      ranges.push([from, to]);
      return { data: dataset.slice(from, to + 1), error: null };
    }, 2);
    expect(rows).toEqual(dataset);
    expect(ranges).toEqual([[0, 1], [2, 3], [4, 5]]);
  });

  it('handles empty and null pages', async () => {
    expect(await fetchAllRows(async () => ({ data: [], error: null }), 2)).toEqual([]);
    expect(await fetchAllRows(async () => ({ data: null, error: null }), 2)).toEqual([]);
  });

  it('propagates errors immediately without fetching further pages', async () => {
    const boom = new Error('query failed');
    let calls = 0;
    await expect(
      fetchAllRows(async () => {
        calls += 1;
        return { data: null, error: boom };
      }, 2),
    ).rejects.toBe(boom);
    expect(calls).toBe(1);
  });

  it('chunks rows into batches and handles empty input', () => {
    expect(chunkRows([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkRows([], 2)).toEqual([]);
  });
});

describe('buildMoviesFromFlatDriveList', () => {
  const folder = (id: string, name: string, parents?: string[]) => ({
    id,
    name,
    mimeType: FOLDER_MIME,
    parents,
  });
  const file = (
    id: string,
    name: string,
    parents: string[],
    mimeType = 'video/mp4',
    size = '1024',
  ) => ({ id, name, mimeType, size, parents });

  it('rebuilds a nested Movies/Series tree and ignores files outside Media', () => {
    const allFiles = [
      folder('root', 'Media'),
      folder('movies', 'Movies', ['root']),
      folder('series', 'Series', ['root']),

      // Movies/harry potter/harry potter 1..3 (mixed subfolder + direct file styles)
      folder('hp', 'harry potter', ['movies']),
      folder('hp1_dir', 'harry potter 1', ['hp']),
      file('hp1', 'Harry Potter 1 (2001).mp4', ['hp1_dir']),
      file('hp1_sub', 'Harry Potter 1 (2001).en.srt', ['hp1_dir'], 'text/plain', '120'),
      file('hp1_aud', 'Harry Potter 1 (2001).hi.m4a', ['hp1_dir'], 'video/mp4', '500'),
      file('hp1_img', 'Harry Potter 1 (2001).jpg', ['hp1_dir'], 'image/jpeg', '300'),
      file('hp2', 'Harry Potter 2 (2002).mp4', ['hp']),
      file('hp3', 'Harry Potter 3 (2004).mp4', ['hp']),

      // Movies/transformers/transformers 1..3
      folder('tr', 'transformers', ['movies']),
      file('tr1', 'Transformers 1 (2007).mp4', ['tr']),
      file('tr2', 'Transformers 2 (2009).mp4', ['tr']),
      file('tr3', 'Transformers 3 (2011).mp4', ['tr']),

      // Standalone movie
      file('bs', 'Battleship (2012).mp4', ['movies']),

      // Series/Dark/Season 1/EP01..EP02
      folder('dark', 'Dark', ['series']),
      folder('dark_s1', 'Season 1', ['dark']),
      file('d1', 'EP01.mp4', ['dark_s1']),
      file('d2', 'EP02.mp4', ['dark_s1']),

      // Series/Stranger Things/S01E01..S02E02
      folder('st', 'Stranger Things', ['series']),
      file('st11', 'S01E01.mp4', ['st']),
      file('st12', 'S01E02.mp4', ['st']),
      file('st21', 'S02E01.mp4', ['st']),
      file('st22', 'S02E02.mp4', ['st']),

      // Unrelated shared folder outside Media (must be ignored)
      folder('other', 'OtherShared'),
      file('junk', 'Secret (2025).mp4', ['other']),
    ];

    const rows = buildMoviesFromFlatDriveList(allFiles);
    const byId = new Map(rows.map((r) => [r.drive_file_id, r]));

    expect(byId.has('junk')).toBe(false);
    expect(rows).toHaveLength(13);

    expect(byId.get('hp1')).toMatchObject({
      kind: 'movie',
      folder: 'Movies',
      collection_name: 'harry potter',
      poster_file_id: 'hp1_img',
      subtitles: [{ id: 'hp1_sub', lang: 'en', label: 'English' }],
      audio_tracks: [{ id: 'hp1_aud', lang: 'hi', label: 'Hindi', mime_type: 'audio/mp4', size: 500 }],
    });
    expect(byId.get('hp2')).toMatchObject({ kind: 'movie', folder: 'Movies', collection_name: 'harry potter' });
    expect(byId.get('tr1')).toMatchObject({ kind: 'movie', folder: 'Movies', collection_name: 'transformers' });
    expect(byId.get('bs')).toMatchObject({ kind: 'movie', folder: 'Movies', collection_name: null, title: 'Battleship', year: 2012 });

    expect(byId.get('d1')).toMatchObject({ kind: 'episode', folder: 'Series', series_name: 'Dark', season: 1, episode: 1 });
    expect(byId.get('d2')).toMatchObject({ kind: 'episode', folder: 'Series', series_name: 'Dark', season: 1, episode: 2 });

    expect(byId.get('st11')).toMatchObject({ kind: 'episode', folder: 'Series', series_name: 'Stranger Things', season: 1, episode: 1 });
    expect(byId.get('st22')).toMatchObject({ kind: 'episode', folder: 'Series', series_name: 'Stranger Things', season: 2, episode: 2 });
  });

  it('groups nested movie subfolders inside extra/ under the parent series as season 0 with sidecars', () => {
    const allFiles = [
      folder('root', 'Media'),
      folder('cartoons', 'Cartoons', ['root']),
      folder('ben10', 'Ben 10', ['cartoons']),
      folder('s1', 'Season 1', ['ben10']),
      file('ep1', 'Ben 10 S01E01.mp4', ['s1']),
      folder('extra', 'extra', ['ben10']),
      folder('soto', 'Secret of the Omnitrix (2007)', ['extra']),
      file('soto_vid', 'Secret of the Omnitrix (2007).mp4', ['soto']),
      file('soto_sub', 'Secret of the Omnitrix (2007).en.srt', ['soto'], 'text/plain', '120'),
    ];

    const rows = buildMoviesFromFlatDriveList(allFiles);
    const byId = new Map(rows.map((r) => [r.drive_file_id, r]));

    expect(byId.get('ep1')).toMatchObject({
      kind: 'episode',
      folder: 'Cartoons',
      series_name: 'Ben 10',
      season: 1,
      episode: 1,
    });
    expect(byId.get('soto_vid')).toMatchObject({
      kind: 'episode',
      folder: 'Cartoons',
      series_name: 'Ben 10',
      season: 0,
      episode: null,
      title: 'Secret of the Omnitrix (2007)',
      subtitles: [{ id: 'soto_sub', lang: 'en', label: 'English' }],
    });
  });

  it('prefers top-level Media when a nested subfolder is also named media', () => {
    const allFiles = [
      folder('root', 'Media'),
      folder('movies', 'Movies', ['root']),
      folder('nested_media', 'media', ['movies']),
      file('m1', 'Dune (2021).mp4', ['movies']),
      file('m2', 'Arrival (2016).mp4', ['nested_media']),
    ];

    const rows = buildMoviesFromFlatDriveList(allFiles);
    expect(rows.map((r) => r.drive_file_id).sort()).toEqual(['m1', 'm2']);
    expect(rows.find((r) => r.drive_file_id === 'm1')?.folder).toBe('Movies');
  });

  it('uses explicit rootId when multiple top-level media folders exist', () => {
    const allFiles = [
      folder('m_a', 'media'),
      folder('m_b', 'Media'),
      file('a1', 'Old (2010).mp4', ['m_a']),
      file('b1', 'New (2024).mp4', ['m_b']),
    ];

    const rows = buildMoviesFromFlatDriveList(allFiles, 'm_b');
    expect(rows.map((r) => r.drive_file_id)).toEqual(['b1']);
  });

  it('throws clear errors when media root is missing or ambiguous', () => {
    expect(() => buildMoviesFromFlatDriveList([])).toThrow('No "media" folder found');
    expect(() =>
      buildMoviesFromFlatDriveList([folder('m_a', 'media'), folder('m_b', 'Media')]),
    ).toThrow('Several "media" folders are shared');
  });

  it('handles cyclic parent references without looping forever', () => {
    const allFiles = [
      folder('root', 'Media'),
      folder('a', 'Movies', ['root']),
      folder('b', 'Loop', ['a']),
      file('v1', 'Heat (1995).mp4', ['b']),
    ];
    // Introduce a cycle a -> b -> a
    allFiles[1].parents = ['root', 'b'];

    const rows = buildMoviesFromFlatDriveList(allFiles);
    expect(rows.map((r) => r.drive_file_id)).toEqual(['v1']);
  });
});

describe('sidecar audio sync state machine', () => {
  it('pauses video when switching to sidecar audio while playing and resumes both when ready', () => {
    const readyVideo = { ...initialAudioSyncState(), videoBuffering: false };
    const selected = onSelectSidecarAudio(readyVideo, true);

    expect(selected.pauseVideo).toBe(true);
    expect(isPlayerBuffering(selected.state)).toBe(true);
    expect(isInternalAudioPause(selected.state)).toBe(true);

    const ready = onAudioReady(selected.state, true);
    expect(ready.resumeBoth).toBe(true);
    expect(ready.playAudioOnly).toBe(false);
    expect(isPlayerBuffering(ready.state)).toBe(false);
    expect(isInternalAudioPause(ready.state)).toBe(false);
  });

  it('does not auto-play when switching to sidecar audio while paused', () => {
    const readyVideo = { ...initialAudioSyncState(), videoBuffering: false };
    const selected = onSelectSidecarAudio(readyVideo, false);

    expect(selected.pauseVideo).toBe(false);
    expect(isPlayerBuffering(selected.state)).toBe(true);
    expect(isInternalAudioPause(selected.state)).toBe(false);

    const ready = onAudioReady(selected.state, true);
    expect(ready.resumeBoth).toBe(false);
    expect(ready.playAudioOnly).toBe(false);
    expect(isPlayerBuffering(ready.state)).toBe(false);
  });

  it('pauses video on mid-playback audio waiting and resumes both on ready', () => {
    const playing = { ...initialAudioSyncState(), videoBuffering: false };
    const waiting = onAudioWaiting(playing, true);

    expect(waiting.pauseVideo).toBe(true);
    expect(isInternalAudioPause(waiting.state)).toBe(true);
    expect(isPlayerBuffering(waiting.state)).toBe(true);

    const ready = onAudioReady(waiting.state, true);
    expect(ready.resumeBoth).toBe(true);
    expect(isPlayerBuffering(ready.state)).toBe(false);
  });

  it('lets the user cancel and re-arm resume while audio is buffering', () => {
    const waiting = onAudioWaiting(
      { ...initialAudioSyncState(), videoBuffering: false },
      true,
    ).state;

    const paused = onTogglePlayWhileAudioBuffering(waiting);
    expect(paused.nextPlaying).toBe(false);
    expect(paused.state.resumeAfterAudio).toBe(false);
    expect(isInternalAudioPause(paused.state)).toBe(false);

    const rearmed = onTogglePlayWhileAudioBuffering(paused.state);
    expect(rearmed.nextPlaying).toBe(true);
    expect(rearmed.state.resumeAfterAudio).toBe(true);

    // If user stays paused when audio finishes buffering, it does not auto-resume.
    const stayedPaused = onAudioReady(paused.state, true);
    expect(stayedPaused.resumeBoth).toBe(false);
    expect(stayedPaused.playAudioOnly).toBe(false);
  });

  it('clears buffering and resumes video when switching back to default or on audio error', () => {
    const waiting = onAudioWaiting(
      { ...initialAudioSyncState(), videoBuffering: false },
      true,
    ).state;

    const fallbackDefault = onSelectDefaultAudio(waiting);
    expect(fallbackDefault.resumeVideo).toBe(true);
    expect(isPlayerBuffering(fallbackDefault.state)).toBe(false);

    const err = onAudioError(waiting, false);
    expect(err.resumeVideo).toBe(true);
    expect(isPlayerBuffering(err.state)).toBe(false);
  });

  it('keeps buffering true until both video and audio are ready', () => {
    const bothBuffering = {
      videoBuffering: true,
      audioBuffering: true,
      resumeAfterAudio: true,
    };
    const audioOnlyReady = onAudioReady(bothBuffering, true);
    expect(isPlayerBuffering(audioOnlyReady.state)).toBe(true);
    expect(audioOnlyReady.state.videoBuffering).toBe(true);
    expect(audioOnlyReady.state.audioBuffering).toBe(false);
  });
});

describe('mobile touch player helpers', () => {
  it('identifies touch and pen pointers', () => {
    expect(isTouchPointer('touch')).toBe(true);
    expect(isTouchPointer('pen')).toBe(true);
    expect(isTouchPointer('mouse')).toBe(false);
    expect(isTouchPointer(undefined)).toBe(false);
  });

  it('reveals controls on touch when hidden while playing instead of toggling play', () => {
    expect(
      resolveVideoSurfaceTap({
        pointerType: 'touch',
        controlsVisible: false,
        playing: true,
        menuOpen: false,
      }),
    ).toBe('show-controls');
  });

  it('hides controls on touch when visible while playing and keeps them visible when paused', () => {
    expect(
      resolveVideoSurfaceTap({
        pointerType: 'touch',
        controlsVisible: true,
        playing: true,
        menuOpen: false,
      }),
    ).toBe('hide-controls');
    expect(
      resolveVideoSurfaceTap({
        pointerType: 'pen',
        controlsVisible: true,
        playing: false,
        menuOpen: false,
      }),
    ).toBe('show-controls');
  });

  it('toggles play on mouse clicks regardless of controls visibility', () => {
    expect(
      resolveVideoSurfaceTap({
        pointerType: 'mouse',
        controlsVisible: false,
        playing: true,
        menuOpen: false,
      }),
    ).toBe('toggle-play');
    expect(
      resolveVideoSurfaceTap({
        pointerType: 'mouse',
        controlsVisible: true,
        playing: false,
        menuOpen: false,
      }),
    ).toBe('toggle-play');
  });

  it('closes menus first for both mouse and touch when a menu is open', () => {
    expect(
      resolveVideoSurfaceTap({
        pointerType: 'mouse',
        controlsVisible: true,
        playing: true,
        menuOpen: true,
      }),
    ).toBe('close-menus');
    expect(
      resolveVideoSurfaceTap({
        pointerType: 'touch',
        controlsVisible: true,
        playing: false,
        menuOpen: true,
      }),
    ).toBe('close-menus');
  });

  it('computes and clamps scrub position and guards invalid inputs', () => {
    expect(computeScrubPosition(150, 100, 200, 120)).toEqual({ pct: 25, time: 30 });
    expect(computeScrubPosition(50, 100, 200, 120)).toEqual({ pct: 0, time: 0 });
    expect(computeScrubPosition(400, 100, 200, 120)).toEqual({ pct: 100, time: 120 });
    expect(computeScrubPosition(150, 100, 0, 120)).toBeNull();
    expect(computeScrubPosition(150, 100, 200, 0)).toBeNull();
    expect(computeScrubPosition(150, 100, 200, Number.NaN)).toBeNull();
  });

  it('steps volume cleanly and handles mute boundaries', () => {
    expect(stepVolume(0.5, false, 0.05)).toEqual({ volume: 0.55, muted: false });
    expect(stepVolume(0.98, false, 0.05)).toEqual({ volume: 1, muted: false });
    expect(stepVolume(0.05, false, -0.05)).toEqual({ volume: 0, muted: true });
    expect(stepVolume(0.8, true, 0.05)).toEqual({ volume: 0.05, muted: false });
  });

  it('classifies touch double-tap skip zones', () => {
    expect(getTapSkipZone(110, 100, 200)).toBe('left');
    expect(getTapSkipZone(200, 100, 200)).toBe('center');
    expect(getTapSkipZone(290, 100, 200)).toBe('right');
    expect(getTapSkipZone(10, 0, 0)).toBe('center');
  });

  it('shows up-next overlay near the end or when ended unless dismissed', () => {
    expect(shouldShowUpNextPrompt(100, 120, true, false, false)).toBe(false);
    expect(shouldShowUpNextPrompt(106, 120, true, false, false)).toBe(true);
    expect(shouldShowUpNextPrompt(106, 120, true, true, false)).toBe(false);
    expect(shouldShowUpNextPrompt(10, 20, true, false, false)).toBe(false);
    expect(shouldShowUpNextPrompt(20, 20, true, false, true)).toBe(true);
    expect(shouldShowUpNextPrompt(120, 120, false, false, true)).toBe(false);
  });

  it('decides whether to lock landscape on fullscreen for mobile vs desktop', () => {
    expect(
      shouldLockLandscapeOnFullscreen({ touchMode: true, viewportWidth: 1280, viewportHeight: 800 }),
    ).toBe(true);
    expect(
      shouldLockLandscapeOnFullscreen({ touchMode: false, viewportWidth: 900, viewportHeight: 700 }),
    ).toBe(true);
    expect(
      shouldLockLandscapeOnFullscreen({ touchMode: false, viewportWidth: 390, viewportHeight: 844 }),
    ).toBe(true);
    expect(
      shouldLockLandscapeOnFullscreen({ touchMode: false, viewportWidth: 901, viewportHeight: 700 }),
    ).toBe(false);
    expect(
      shouldLockLandscapeOnFullscreen({ touchMode: false, viewportWidth: 0, viewportHeight: 700 }),
    ).toBe(false);
    expect(
      shouldLockLandscapeOnFullscreen({ touchMode: false, viewportWidth: Number.NaN, viewportHeight: 700 }),
    ).toBe(false);
    expect(
      shouldLockLandscapeOnFullscreen({ touchMode: true, viewportWidth: 0, viewportHeight: 0 }),
    ).toBe(true);
  });

  it('locks landscape orientation safely and reports success/failure', async () => {
    const calls: string[] = [];
    expect(
      await lockLandscapeOrientation({
        lock: async (orientation) => {
          calls.push(orientation);
        },
      }),
    ).toBe(true);
    expect(calls).toEqual(['landscape']);

    expect(
      await lockLandscapeOrientation({
        lock: async () => {
          throw new Error('NotSupportedError');
        },
      }),
    ).toBe(false);

    expect(await lockLandscapeOrientation(undefined)).toBe(false);
    expect(await lockLandscapeOrientation(null)).toBe(false);
    expect(await lockLandscapeOrientation({})).toBe(false);
  });

  it('unlocks screen orientation safely even when missing or throwing', () => {
    let unlocked = 0;
    unlockScreenOrientation({
      unlock: () => {
        unlocked += 1;
      },
    });
    expect(unlocked).toBe(1);

    expect(() =>
      unlockScreenOrientation({
        unlock: () => {
          throw new Error('InvalidStateError');
        },
      }),
    ).not.toThrow();
    expect(() => unlockScreenOrientation(undefined)).not.toThrow();
    expect(() => unlockScreenOrientation(null)).not.toThrow();
    expect(() => unlockScreenOrientation({})).not.toThrow();
  });
});

describe('TMDB metadata refresh predicates', () => {
  it('re-queries checked movies only when name/kind changed or refreshMetadata is true', () => {
    const prev = { name: 'Dune.mp4', kind: 'movie', tmdb_checked: true };
    expect(shouldLookupTmdbMovie(undefined, { name: 'Dune.mp4', kind: 'movie' }, false)).toBe(true);
    expect(shouldLookupTmdbMovie(prev, { name: 'Dune.mp4', kind: 'movie' }, false)).toBe(false);
    expect(shouldLookupTmdbMovie(prev, { name: 'Dune.2021.mp4', kind: 'movie' }, false)).toBe(true);
    expect(shouldLookupTmdbMovie(prev, { name: 'Dune.mp4', kind: 'movie' }, true)).toBe(true);
  });

  it('normalizes series keys and re-queries series only when unchecked or refreshMetadata is true', () => {
    expect(normalizeSeriesKey('  Ben 10 Classic  ')).toBe('ben 10 classic');
    const cached = new Map([
      ['dark', { tmdb_checked: true }],
      ['severance', { tmdb_checked: false }],
    ]);
    expect(shouldLookupTmdbSeries('dark', cached, false)).toBe(false);
    expect(shouldLookupTmdbSeries('dark', cached, true)).toBe(true);
    expect(shouldLookupTmdbSeries('severance', cached, false)).toBe(true);
    expect(shouldLookupTmdbSeries('lost', cached, false)).toBe(true);
  });
});

describe('sync diff helpers', () => {
  const baseMovie = {
    drive_file_id: 'm1',
    name: 'Arrival (2016).mp4',
    title: 'Arrival',
    year: 2016,
    folder: 'Movies',
    mime_type: 'video/mp4',
    size: 1000,
    duration_seconds: 6960,
    poster_file_id: null,
    poster_mime_type: null,
    modified_time: '2026-12-26T12:00:00.000Z',
    available: true,
    poster_url: 'https://img/arrival.jpg',
    overview: 'First contact.',
    tmdb_checked: true,
    subtitles: [{ id: 's1', lang: 'en', label: 'English' }],
    audio_tracks: [{ id: 'a1', lang: 'hi', label: 'Hindi', mime_type: 'audio/mp4', size: 500 }],
    kind: 'movie' as const,
    collection_name: null,
    series_name: null,
    season: null,
    episode: null,
    episode_title: null,
  };

  it('ignores Postgres timestamp format, stringified size, and JSONB key order', () => {
    const prev = {
      ...baseMovie,
      size: '1000',
      modified_time: '2026-12-26T12:00:00+00:00',
      subtitles: [{ label: 'English', id: 's1', lang: 'en' }],
      audio_tracks: [{ size: 500, mime_type: 'audio/mp4', label: 'Hindi', lang: 'hi', id: 'a1' }],
    };
    expect(hasMovieChanged(prev, baseMovie)).toBe(false);
  });

  it('detects new movies and meaningful field changes', () => {
    expect(hasMovieChanged(undefined, baseMovie)).toBe(true);
    expect(hasMovieChanged(baseMovie, { ...baseMovie, title: 'Arrival (Extended)' })).toBe(true);
    expect(hasMovieChanged({ ...baseMovie, available: false }, baseMovie)).toBe(true);
    expect(hasMovieChanged(baseMovie, { ...baseMovie, poster_url: 'https://img/new.jpg' })).toBe(true);
    expect(hasMovieChanged(baseMovie, { ...baseMovie, overview: 'Updated.' })).toBe(true);
    expect(hasMovieChanged(baseMovie, { ...baseMovie, tmdb_id: 329865 })).toBe(true);
    expect(
      hasMovieChanged(baseMovie, {
        ...baseMovie,
        subtitles: [{ id: 's1', lang: 'en', label: 'English (SDH)' }],
      }),
    ).toBe(true);
    expect(hasMovieChanged(baseMovie, { ...baseMovie, audio_tracks: [] })).toBe(true);
  });

  it('detects series changes and finds only missing available movie IDs', () => {
    const series = {
      series_key: 'ben 10',
      name: 'Ben 10',
      poster_url: 'https://img/ben10.jpg',
      overview: 'Omnitrix.',
      tmdb_checked: true,
    };
    expect(hasSeriesChanged(undefined, series)).toBe(true);
    expect(hasSeriesChanged(series, { ...series })).toBe(false);
    expect(hasSeriesChanged(series, { ...series, poster_url: 'https://img/new.jpg' })).toBe(true);
    expect(hasSeriesChanged(series, { ...series, overview: 'New.' })).toBe(true);
    expect(hasSeriesChanged(series, { ...series, tmdb_id: 12345 })).toBe(true);
    expect(hasSeriesChanged(series, { ...series, tmdb_checked: false })).toBe(true);

    expect(
      getMissingAvailableIds(
        [
          { drive_file_id: 'keep', available: true },
          { drive_file_id: 'gone', available: true },
          { drive_file_id: 'already_hidden', available: false },
        ],
        new Set(['keep']),
      ),
    ).toEqual(['gone']);
  });
});
