import { describe, expect, it } from 'vitest';
import {
  buildLocalSubtitleFilename,
  findActiveSubtitleCue,
  parseSubtitleCues,
  parseSubtitleTimestamp,
} from '../shared/playback';

describe('parseSubtitleTimestamp', () => {
  it('parses SRT, VTT, and short MM:SS.mmm timestamps', () => {
    expect(parseSubtitleTimestamp('00:00:01,250')).toBeCloseTo(1.25, 3);
    expect(parseSubtitleTimestamp('01:02:03.450')).toBeCloseTo(3723.45, 3);
    expect(parseSubtitleTimestamp('05:12.500')).toBeCloseTo(312.5, 3);
  });

  it('rejects invalid timestamps', () => {
    expect(parseSubtitleTimestamp('')).toBeNull();
    expect(parseSubtitleTimestamp('00:75:00,000')).toBeNull();
    expect(parseSubtitleTimestamp('00:00:61.000')).toBeNull();
    expect(parseSubtitleTimestamp('invalid')).toBeNull();
  });
});

describe('parseSubtitleCues', () => {
  it('parses SRT with BOM, CRLF, multi-line cues, and strips HTML/ASS tags', () => {
    const srt = [
      '\uFEFF1',
      '00:00:01,000 --> 00:00:03,500',
      '{\\an8}<i>Hello</i>',
      '<b>World</b>',
      '',
      '2',
      '00:00:05,000 --> 00:00:07,000',
      '<font color="#ffff00">Line two</font>',
    ].join('\r\n');

    expect(parseSubtitleCues(srt)).toEqual([
      { start: 1, end: 3.5, text: 'Hello\nWorld' },
      { start: 5, end: 7, text: 'Line two' },
    ]);
  });

  it('parses WebVTT, skipping header/NOTE/STYLE/REGION blocks and cue settings', () => {
    const vtt = `WEBVTT - Sample

STYLE
::cue { color: white; }

NOTE This is a comment

REGION
id:top

intro-1
00:02.000 --> 00:04.000 align:center line:85%
Welcome back.

00:00:04.500 --> 00:00:06.000
Second line.

00:00:08.000 --> 00:00:07.000
Invalid reversed cue.
`;

    expect(parseSubtitleCues(vtt)).toEqual([
      { start: 2, end: 4, text: 'Welcome back.' },
      { start: 4.5, end: 6, text: 'Second line.' },
    ]);
  });

  it('returns sorted cues and drops empty cues', () => {
    const input = `
00:00:10,000 --> 00:00:12,000
Later

00:00:02,000 --> 00:00:03,000
<i></i>

00:00:01,000 --> 00:00:02,000
First
`;

    expect(parseSubtitleCues(input)).toEqual([
      { start: 1, end: 2, text: 'First' },
      { start: 10, end: 12, text: 'Later' },
    ]);
  });
});

describe('findActiveSubtitleCue', () => {
  const cues = [
    { start: 1, end: 3, text: 'One' },
    { start: 2.5, end: 4, text: 'Two' },
    { start: 6, end: 8, text: 'Three' },
  ];

  it('returns active cue text including overlaps and empty outside ranges', () => {
    expect(findActiveSubtitleCue(cues, 0.5)).toBe('');
    expect(findActiveSubtitleCue(cues, 1)).toBe('One');
    expect(findActiveSubtitleCue(cues, 2.75)).toBe('One\nTwo');
    expect(findActiveSubtitleCue(cues, 4.5)).toBe('');
    expect(findActiveSubtitleCue(cues, 6.5)).toBe('Three');
    expect(findActiveSubtitleCue([], 1)).toBe('');
    expect(findActiveSubtitleCue(cues, Number.NaN)).toBe('');
  });
});

describe('buildLocalSubtitleFilename', () => {
  it('uses exact Drive filename stem when available and matches Drive sidecar conventions', () => {
    expect(
      buildLocalSubtitleFilename(
        { title: 'Dark S01E01', year: 2017 },
        { lang: 'en', label: 'English' },
        '1\n00:00:01,000 --> 00:00:02,000\nHi',
        'Dark.S01E01.1080p.WEB-DL.mp4',
      ),
    ).toBe('Dark.S01E01.1080p.WEB-DL.en.srt');
  });

  it('falls back to title and year when Drive filename is missing', () => {
    expect(
      buildLocalSubtitleFilename(
        { title: 'Arrival', year: 2016 },
        { lang: 'en', label: 'English' },
        '1\n00:00:01,000 --> 00:00:02,000\nHi',
      ),
    ).toBe('Arrival (2016).en.srt');

    expect(
      buildLocalSubtitleFilename(
        { title: 'Untitled', year: null },
        { lang: 'hi', label: 'Hindi' },
        '1\n00:00:01,000 --> 00:00:02,000\nNamaste',
      ),
    ).toBe('Untitled.hi.srt');
  });

  it('adds .hi qualifier for hearing-impaired labels and detects WebVTT', () => {
    expect(
      buildLocalSubtitleFilename(
        { title: 'Dune', year: 2021 },
        { lang: 'en', label: 'English (HI)' },
        'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi',
        'Dune (2021).mkv',
      ),
    ).toBe('Dune (2021).en.hi.vtt');

    expect(
      buildLocalSubtitleFilename(
        { title: 'Dune', year: 2021 },
        { lang: 'en', label: 'English' },
        '\uFEFFWEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi',
      ),
    ).toBe('Dune (2021).en.vtt');
  });

  it('omits und language and sanitizes invalid filename characters', () => {
    expect(
      buildLocalSubtitleFilename(
        { title: 'Foo: Bar? / Baz*', year: null },
        { lang: 'und', label: 'Unknown' },
        '1\n00:00:01,000 --> 00:00:02,000\nHi',
      ),
    ).toBe('Foo Bar Baz.srt');
  });
});
