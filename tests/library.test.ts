import { describe, expect, it } from 'vitest';
import { parseTitle, toMovies } from '../supabase/functions/media/library.ts';
import { resumeAt, srtToVtt } from '../src/playback.ts';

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
});
