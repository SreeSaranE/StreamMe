import { describe, expect, it } from 'vitest';
import { buildTmdbRequest, parseTitle, pickTmdbMatch, TMDB_IMAGE_BASE, toMovies } from '../supabase/functions/media/library.ts';
import { formatDuration, formatTime, resumeAt, srtToVtt } from '../src/playback.ts';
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
    const file = (id: string, name: string, mimeType = 'application/octet-stream') => ({ id, name, mimeType, size: '10' });
    const movies = toMovies([
      file('v', 'Up (2009).mp4', 'video/mp4'),
      file('p', 'Up (2009).png', 'image/png'),
      file('fr', 'Up (2009).fr.srt'),
      file('en', 'Up (2009).en.srt'),
      file('x', 'notes.txt', 'text/plain'),
    ], 'Kids');
    expect(movies).toHaveLength(1);
    expect(movies[0]).toMatchObject({ drive_file_id: 'v', poster_file_id: 'p', poster_mime_type: 'image/png', subtitle_file_id: 'en', folder: 'Kids' });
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
});

describe('preferences', () => {
  it('matches the chosen design defaults', () => {
    expect(DEFAULT_PREFERENCES).toMatchObject({
      themeMode: 'light',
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
  });

  it('picks best TMDB match with poster and year preference', () => {
    expect(pickTmdbMatch([], 2016)).toEqual({ poster_url: null, overview: null });

    const exact = pickTmdbMatch(
      [
        { id: 1, release_date: '2016-01-01', poster_path: null, overview: 'No poster' },
        { id: 2, release_date: '1996-05-31', poster_path: '/old.jpg', overview: 'Old movie' },
        { id: 3, release_date: '2016-11-11', poster_path: '/arrival.jpg', overview: '  First contact.  ' },
      ],
      2016,
    );
    expect(exact).toEqual({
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
