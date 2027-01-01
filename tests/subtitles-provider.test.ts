import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  buildOpenSubtitlesDownloadRequest,
  buildOpenSubtitlesSearchRequest,
  buildSubdlSearchRequest,
  decodeSubtitleBytes,
  extractAndValidateSubtitleText,
  extractSubtitleFromZip,
  formatOnlineSubtitleLabel,
  isAllowedSubdlDownloadUrl,
  MAX_SUBTITLE_BYTES,
  normalizeSubdlDownloadUrl,
  normalizeSubtitleLang,
  parseOpenSubtitlesSearchResponse,
  parseSubdlSearchResponse,
  rankSubtitleCandidates,
  type OnlineSubtitleCandidate,
} from '../supabase/functions/media/subtitles.ts';

function createZipBuffer(
  files: Array<{ name: string; content: string | Uint8Array; compress?: boolean }>,
): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const raw = typeof file.content === 'string' ? enc.encode(file.content) : file.content;
    const method = file.compress ? 8 : 0;
    const data = file.compress ? new Uint8Array(deflateRawSync(raw)) : raw;

    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

const SAMPLE_SRT = '1\r\n00:00:01,000 --> 00:00:03,000\r\nHello world\r\n';

describe('subtitle provider helpers', () => {
  it('normalizes language codes and formats labels', () => {
    expect(normalizeSubtitleLang('ENG')).toBe('en');
    expect(normalizeSubtitleLang('en-US')).toBe('en');
    expect(normalizeSubtitleLang('Tamil')).toBe('ta');
    expect(normalizeSubtitleLang('', 'hi')).toBe('hi');
    expect(formatOnlineSubtitleLabel('en', false)).toBe('English');
    expect(formatOnlineSubtitleLabel('en', true)).toBe('English (HI)');
    expect(formatOnlineSubtitleLabel('ta', false)).toBe('Tamil');
  });

  it('guards SubDL download URLs against SSRF', () => {
    expect(isAllowedSubdlDownloadUrl('https://dl.subdl.com/subtitle/123.zip')).toBe(true);
    expect(isAllowedSubdlDownloadUrl('https://api.subdl.com/file/1.srt')).toBe(true);
    expect(isAllowedSubdlDownloadUrl('http://dl.subdl.com/subtitle/123.zip')).toBe(false);
    expect(isAllowedSubdlDownloadUrl('https://evil.example/subtitle/123.zip')).toBe(false);
    expect(normalizeSubdlDownloadUrl('/subtitle/123-456.zip')).toBe(
      'https://dl.subdl.com/subtitle/123-456.zip',
    );
    expect(normalizeSubdlDownloadUrl('https://evil.example/foo.srt')).toBeNull();
  });

  it('builds SubDL search URLs with tmdb_id or title fallback', () => {
    const byTmdb = buildSubdlSearchRequest(
      {
        kind: 'episode',
        title: 'Dark',
        year: 2017,
        tmdbId: 70523,
        season: 1,
        episode: 2,
        lang: 'en',
      },
      'subdl-key',
    );
    const u1 = new URL(byTmdb.url);
    expect(u1.searchParams.get('api_key')).toBe('subdl-key');
    expect(u1.searchParams.get('type')).toBe('tv');
    expect(u1.searchParams.get('tmdb_id')).toBe('70523');
    expect(u1.searchParams.get('season_number')).toBe('1');
    expect(u1.searchParams.get('episode_number')).toBe('2');
    expect(u1.searchParams.get('languages')).toBe('EN');
    expect(u1.searchParams.get('unpack')).toBe('1');
    expect(u1.searchParams.get('film_name')).toBeNull();

    const byQuery = buildSubdlSearchRequest(
      {
        kind: 'movie',
        title: 'Arrival',
        year: 2016,
        tmdbId: 329865,
        queryOverride: 'Arrival 2016',
        lang: 'hi',
      },
      'subdl-key',
    );
    const u2 = new URL(byQuery.url);
    expect(u2.searchParams.get('tmdb_id')).toBeNull();
    expect(u2.searchParams.get('film_name')).toBe('Arrival 2016');
    expect(u2.searchParams.get('languages')).toBe('HI');
    expect(u2.searchParams.get('type')).toBe('movie');
  });

  it('parses SubDL unpacked files and zip fallback entries', () => {
    const parsed = parseSubdlSearchResponse({
      subtitles: [
        {
          n_id: '100-200',
          name: 'Dark.S01.1080p.BluRay',
          language: 'EN',
          hi: false,
          url: '/subtitle/100-200.zip',
          unpack_files: [
            {
              file_n_id: 'f1',
              name: 'Dark.S01E01.1080p.BluRay.srt',
              format: 'srt',
              url: '/subtitle/100-200/f1',
              season: 1,
              episode: 1,
            },
            {
              file_n_id: 'f2',
              name: 'readme.txt',
              format: 'txt',
              url: '/subtitle/100-200/f2',
            },
          ],
        },
        {
          n_id: '300-400',
          name: 'Arrival.2016.WEB-DL',
          lang: 'EN',
          hi: true,
          url: 'https://dl.subdl.com/subtitle/300-400.zip',
        },
        {
          n_id: 'bad',
          name: 'Evil',
          url: 'https://evil.example/sub.zip',
        },
      ],
    });

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      provider: 'subdl',
      providerSubId: '100-200/f1',
      lang: 'en',
      format: 'srt',
      downloadUrl: 'https://dl.subdl.com/subtitle/100-200/f1',
      season: 1,
      episode: 1,
    });
    expect(parsed[1]).toMatchObject({
      provider: 'subdl',
      providerSubId: '300-400',
      hi: true,
      label: 'English (HI)',
      format: 'zip',
      downloadUrl: 'https://dl.subdl.com/subtitle/300-400.zip',
    });
  });

  it('builds sorted OpenSubtitles requests and parses responses', () => {
    const req = buildOpenSubtitlesSearchRequest(
      {
        kind: 'episode',
        title: 'Dark',
        tmdbId: 70523,
        season: 1,
        episode: 3,
        lang: 'en',
      },
      'os-key',
    );
    const u = new URL(req.url);
    expect([...u.searchParams.keys()]).toEqual([
      'episode_number',
      'languages',
      'parent_tmdb_id',
      'season_number',
      'type',
    ]);
    expect(u.searchParams.get('type')).toBe('episode');
    expect(req.headers['Api-Key']).toBe('os-key');

    const movieReq = buildOpenSubtitlesSearchRequest(
      { kind: 'movie', title: 'Arrival', tmdbId: 329865, lang: 'en' },
      'os-key',
    );
    expect(new URL(movieReq.url).searchParams.get('tmdb_id')).toBe('329865');

    const dlReq = buildOpenSubtitlesDownloadRequest(9999, 'os-key', 'jwt-tok');
    expect(dlReq.method).toBe('POST');
    expect(dlReq.headers.Authorization).toBe('Bearer jwt-tok');
    expect(JSON.parse(dlReq.body)).toEqual({ file_id: 9999, sub_format: 'srt' });

    const parsed = parseOpenSubtitlesSearchResponse({
      data: [
        {
          id: 'ignored-top-id',
          attributes: {
            language: 'en',
            hearing_impaired: true,
            download_count: 1500,
            release: 'Dark.S01E03.1080p.NF.WEB-DL',
            feature_details: { season_number: 1, episode_number: 3 },
            files: [{ file_id: 777, file_name: 'Dark.S01E03.srt' }],
          },
        },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      provider: 'opensubtitles',
      providerSubId: '777',
      hi: true,
      season: 1,
      episode: 3,
      downloadCount: 1500,
    });
  });

  it('ranks candidates by episode match, format, non-HI, release overlap, and dedupes', () => {
    const candidates: OnlineSubtitleCandidate[] = [
      {
        provider: 'subdl',
        providerSubId: 'wrong-ep',
        lang: 'en',
        label: 'English',
        releaseName: 'Show.S01E02.1080p.WEB-DL',
        hi: false,
        format: 'srt',
        downloadUrl: 'https://dl.subdl.com/1',
        season: 1,
        episode: 2,
        downloadCount: 9999,
      },
      {
        provider: 'subdl',
        providerSubId: 'hi-zip',
        lang: 'en',
        label: 'English (HI)',
        releaseName: 'Show.S01E01.720p.HDTV',
        hi: true,
        format: 'zip',
        downloadUrl: 'https://dl.subdl.com/2',
        season: 1,
        episode: 1,
        downloadCount: 10,
      },
      {
        provider: 'subdl',
        providerSubId: 'best',
        lang: 'en',
        label: 'English',
        releaseName: 'Show.S01E01.1080p.BluRay.x264',
        hi: false,
        format: 'srt',
        downloadUrl: 'https://dl.subdl.com/3',
        season: 1,
        episode: 1,
        downloadCount: 100,
      },
      {
        provider: 'subdl',
        providerSubId: 'best',
        lang: 'en',
        label: 'English',
        releaseName: 'Duplicate',
        hi: false,
        format: 'srt',
        downloadUrl: 'https://dl.subdl.com/3',
        season: 1,
        episode: 1,
        downloadCount: 100,
      },
    ];

    const ranked = rankSubtitleCandidates(candidates, {
      kind: 'episode',
      title: 'Show',
      fileName: 'Show.S01E01.1080p.BluRay.mp4',
      season: 1,
      episode: 1,
    });
    expect(ranked.map((c) => c.providerSubId)).toEqual(['best', 'hi-zip']);
  });

  it('extracts stored and deflated subtitle ZIPs, selects matching episode, and skips __MACOSX', async () => {
    const zip = createZipBuffer([
      { name: '__MACOSX/._Show.S01E02.srt', content: 'junk', compress: false },
      { name: 'Show.S01E01.srt', content: '1\n00:00:01,000 --> 00:00:02,000\nEp 1\n', compress: false },
      { name: 'Show.S01E02.srt', content: '1\n00:00:01,000 --> 00:00:02,000\nEp 2\n', compress: true },
    ]);

    const extracted = await extractSubtitleFromZip(zip, { season: 1, episode: 2 });
    expect(decodeSubtitleBytes(extracted)).toContain('Ep 2');

    const validated = await extractAndValidateSubtitleText(zip, { season: 1, episode: 1 });
    expect(validated).toContain('Ep 1');
  });

  it('falls back to Windows-1252 decoding and rejects invalid or oversized payloads', async () => {
    // 0x92 is right single quote in Windows-1252 (invalid standalone UTF-8 byte).
    const prefix = new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,000\nIt');
    const suffix = new TextEncoder().encode('s alive\n');
    const win1252 = new Uint8Array(prefix.length + 1 + suffix.length);
    win1252.set(prefix, 0);
    win1252[prefix.length] = 0x92;
    win1252.set(suffix, prefix.length + 1);

    const decoded = await extractAndValidateSubtitleText(win1252);
    expect(decoded).toContain('It\u2019s alive');

    const plainSrt = new TextEncoder().encode(`\uFEFF${SAMPLE_SRT}`);
    expect(await extractAndValidateSubtitleText(plainSrt)).toBe(
      '1\n00:00:01,000 --> 00:00:03,000\nHello world',
    );

    const html = new TextEncoder().encode('<html><body>Not a subtitle</body></html>');
    await expect(extractAndValidateSubtitleText(html)).rejects.toThrow(/valid subtitle cues/i);

    const huge = new Uint8Array(MAX_SUBTITLE_BYTES + 10);
    huge.fill(0x61);
    await expect(extractAndValidateSubtitleText(huge)).rejects.toThrow(/maximum allowed size/i);
  });
});
