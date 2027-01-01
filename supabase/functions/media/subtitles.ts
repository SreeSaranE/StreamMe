// Pure helpers for searching, ranking, downloading, unzipping, and validating
// subtitles from SubDL (primary) and OpenSubtitles REST API v1 (fallback).
// Zero external imports and zero Deno-only globals so Vitest can test directly.

export const MAX_SUBTITLE_BYTES = 1024 * 1024; // 1 MB
const MAX_ZIP_BYTES = 10 * 1024 * 1024; // 10 MB safety cap for downloaded ZIP archives
const SUBDL_API_BASE = 'https://api.subdl.com/api/v1/subtitles';
const SUBDL_DL_BASE = 'https://dl.subdl.com';
const OPENSUBTITLES_API_BASE = 'https://api.opensubtitles.com/api/v1';
const DEFAULT_OPENSUBTITLES_USER_AGENT = 'StreamMe v1.0.0';
const ALLOWED_SUBDL_HOSTS = new Set(['dl.subdl.com', 'api.subdl.com']);
const SUB_FILE_EXT = /\.(srt|vtt)$/i;
const ZIP_MAGIC_0 = 0x50; // P
const ZIP_MAGIC_1 = 0x4b; // K
const ZIP_MAGIC_2 = 0x03;
const ZIP_MAGIC_3 = 0x04;
const EOCD_SIGNATURE = 0x06054b50;
const CD_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const TEXT_ENCODER = new TextEncoder();

export type SubtitleProvider = 'subdl' | 'opensubtitles';

export interface SubtitleSearchTarget {
  kind: 'movie' | 'episode';
  title: string;
  fileName?: string | null;
  year?: number | null;
  tmdbId?: number | null;
  season?: number | null;
  episode?: number | null;
  lang?: string | null;
  queryOverride?: string | null;
}

export interface OnlineSubtitleCandidate {
  provider: SubtitleProvider;
  providerSubId: string;
  lang: string;
  label: string;
  releaseName: string;
  hi: boolean;
  format: 'srt' | 'vtt' | 'zip';
  downloadUrl: string | null;
  season: number | null;
  episode: number | null;
  downloadCount: number;
}

export interface SubtitleProviderRequest {
  url: string;
  headers: Record<string, string>;
}

export interface SubtitlePostRequest extends SubtitleProviderRequest {
  method: 'POST';
  body: string;
}

export interface PreferredEpisode {
  season?: number | null;
  episode?: number | null;
}

const LANG_LABELS: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  kn: 'Kannada',
  bn: 'Bengali',
  mr: 'Marathi',
  pa: 'Punjabi',
  ur: 'Urdu',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  ru: 'Russian',
  ar: 'Arabic',
  tr: 'Turkish',
  th: 'Thai',
  vi: 'Vietnamese',
  id: 'Indonesian',
  nl: 'Dutch',
  pl: 'Polish',
  sv: 'Swedish',
  no: 'Norwegian',
  da: 'Danish',
  fi: 'Finnish',
};

const LANG_ALIASES: Record<string, string> = {
  eng: 'en',
  english: 'en',
  hin: 'hi',
  hindi: 'hi',
  tam: 'ta',
  tamil: 'ta',
  tel: 'te',
  telugu: 'te',
  mal: 'ml',
  malayalam: 'ml',
  kan: 'kn',
  kannada: 'kn',
  ben: 'bn',
  bengali: 'bn',
  mar: 'mr',
  marathi: 'mr',
  pan: 'pa',
  punjabi: 'pa',
  urd: 'ur',
  urdu: 'ur',
  spa: 'es',
  spanish: 'es',
  fra: 'fr',
  fre: 'fr',
  french: 'fr',
  deu: 'de',
  ger: 'de',
  german: 'de',
  ita: 'it',
  italian: 'it',
  por: 'pt',
  portuguese: 'pt',
  jpn: 'ja',
  japanese: 'ja',
  kor: 'ko',
  korean: 'ko',
  zho: 'zh',
  chi: 'zh',
  chinese: 'zh',
  rus: 'ru',
  russian: 'ru',
  ara: 'ar',
  arabic: 'ar',
  tur: 'tr',
  turkish: 'tr',
  tha: 'th',
  thai: 'th',
  vie: 'vi',
  vietnamese: 'vi',
  ind: 'id',
  indonesian: 'id',
  nld: 'nl',
  dut: 'nl',
  dutch: 'nl',
  pol: 'pl',
  polish: 'pl',
  swe: 'sv',
  swedish: 'sv',
  nor: 'no',
  norwegian: 'no',
  dan: 'da',
  danish: 'da',
  fin: 'fi',
  finnish: 'fi',
};

const RELEASE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'mp4', 'mkv', 'm4v', 'mov', 'webm',
  'srt', 'vtt', 'sub', 'subtitles', 'subtitle', 'eng', 'english',
]);

export function normalizeSubtitleLang(raw: string | null | undefined, fallback = 'en'): string {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned) return fallback;
  const primary = cleaned.split(/[-_]/)[0].trim();
  if (LANG_ALIASES[primary]) return LANG_ALIASES[primary];
  if (LANG_LABELS[primary]) return primary;
  if (/^[a-z]{2,3}$/.test(primary)) return primary;
  return fallback;
}

export function formatOnlineSubtitleLabel(lang: string, hi = false): string {
  const code = normalizeSubtitleLang(lang, 'en');
  const base = LANG_LABELS[code] ?? code.toUpperCase();
  return hi ? `${base} (HI)` : base;
}

export function toSubdlLanguageParam(lang: string | null | undefined): string {
  return normalizeSubtitleLang(lang, 'en').toUpperCase();
}

export function isAllowedSubdlDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_SUBDL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function normalizeSubdlDownloadUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('/') ? `${SUBDL_DL_BASE}${trimmed}` : trimmed;
  return isAllowedSubdlDownloadUrl(candidate) ? candidate : null;
}

export function buildSubdlSearchRequest(
  target: SubtitleSearchTarget,
  apiKey: string,
): SubtitleProviderRequest {
  const url = new URL(SUBDL_API_BASE);
  const lang = toSubdlLanguageParam(target.lang);
  const queryOverride = target.queryOverride?.trim() || '';
  const hasValidTmdb =
    !queryOverride && typeof target.tmdbId === 'number' && Number.isInteger(target.tmdbId) && target.tmdbId > 0;

  url.searchParams.set('api_key', apiKey.trim());
  url.searchParams.set('languages', lang);
  url.searchParams.set('subs_per_page', '30');
  url.searchParams.set('unpack', '1');
  url.searchParams.set('type', target.kind === 'episode' ? 'tv' : 'movie');

  if (hasValidTmdb) {
    url.searchParams.set('tmdb_id', String(target.tmdbId));
  } else {
    const filmName = queryOverride || target.title.trim();
    if (filmName) url.searchParams.set('film_name', filmName);
    if (!queryOverride && target.year && Number.isInteger(target.year)) {
      url.searchParams.set('year', String(target.year));
    }
  }

  if (target.kind === 'episode') {
    if (typeof target.season === 'number' && target.season >= 0) {
      url.searchParams.set('season_number', String(target.season));
    }
    if (typeof target.episode === 'number' && target.episode >= 0) {
      url.searchParams.set('episode_number', String(target.episode));
    }
  }

  return {
    url: url.toString(),
    headers: { Accept: 'application/json' },
  };
}

function asNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseEpisodeFromName(name: string): { season: number | null; episode: number | null } {
  const sxe = /\bS(\d{1,2})\s*E(\d{1,3})\b/i.exec(name) ?? /\b(\d{1,2})x(\d{1,3})\b/i.exec(name);
  if (sxe) {
    return { season: Number(sxe[1]), episode: Number(sxe[2]) };
  }
  return { season: null, episode: null };
}

function subtitleFormatFromName(name: string, rawFormat?: unknown): 'srt' | 'vtt' | 'zip' {
  const fmt = asString(rawFormat).toLowerCase();
  if (fmt === 'vtt' || /\.vtt$/i.test(name)) return 'vtt';
  if (fmt === 'srt' || /\.srt$/i.test(name)) return 'srt';
  return 'zip';
}

export function parseSubdlSearchResponse(
  body: unknown,
  fallbackLang = 'en',
): OnlineSubtitleCandidate[] {
  if (!body || typeof body !== 'object') return [];
  const rawList = (body as { subtitles?: unknown }).subtitles;
  if (!Array.isArray(rawList)) return [];

  const normFallback = normalizeSubtitleLang(fallbackLang, 'en');
  const candidates: OnlineSubtitleCandidate[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const parentId = asString(entry.n_id) || asString(entry.sd_id);
    const parentName = asString(entry.release_name) || asString(entry.name) || 'Subtitle';
    const parentLang = normalizeSubtitleLang(
      asString(entry.lang) || asString(entry.language),
      normFallback,
    );
    const parentHi = Boolean(entry.hi);
    const parentSeason = asNumberOrNull(entry.season);
    const parentEpisode = asNumberOrNull(entry.episode);
    const parentDownloads = asNumberOrNull(entry.downloads) ?? 0;

    const unpackFiles = Array.isArray(entry.unpack_files) ? entry.unpack_files : [];
    const subtitleUnpackFiles = unpackFiles.filter((f): f is Record<string, unknown> => {
      if (!f || typeof f !== 'object') return false;
      const rec = f as Record<string, unknown>;
      const fName = asString(rec.name) || asString(rec.release_name);
      const fFmt = asString(rec.format).toLowerCase();
      return fFmt === 'srt' || fFmt === 'vtt' || SUB_FILE_EXT.test(fName);
    });

    if (subtitleUnpackFiles.length > 0) {
      for (const file of subtitleUnpackFiles) {
        const downloadUrl = normalizeSubdlDownloadUrl(asString(file.url));
        if (!downloadUrl) continue;
        const fileName = asString(file.name) || asString(file.release_name) || parentName;
        const parsedEp = parseEpisodeFromName(fileName);
        const fileId = asString(file.file_n_id) || asString(file.n_id) || fileName;
        const providerSubId = parentId && !fileId.startsWith(`${parentId}/`)
          ? `${parentId}/${fileId}`
          : fileId;
        const lang = normalizeSubtitleLang(asString(file.language) || asString(file.lang), parentLang);
        const hi = typeof file.hi === 'boolean' ? file.hi : parentHi;
        const season = asNumberOrNull(file.season) ?? parsedEp.season ?? parentSeason;
        const episode = asNumberOrNull(file.episode) ?? parsedEp.episode ?? parentEpisode;
        candidates.push({
          provider: 'subdl',
          providerSubId,
          lang,
          label: formatOnlineSubtitleLabel(lang, hi),
          releaseName: asString(file.release_name) || fileName,
          hi,
          format: subtitleFormatFromName(fileName, file.format),
          downloadUrl,
          season,
          episode,
          downloadCount: parentDownloads,
        });
      }
      continue;
    }

    const downloadUrl = normalizeSubdlDownloadUrl(asString(entry.url));
    if (!downloadUrl) continue;
    const parsedEp = parseEpisodeFromName(parentName);
    const providerSubId = parentId || downloadUrl;
    candidates.push({
      provider: 'subdl',
      providerSubId,
      lang: parentLang,
      label: formatOnlineSubtitleLabel(parentLang, parentHi),
      releaseName: parentName,
      hi: parentHi,
      format: subtitleFormatFromName(parentName, entry.format),
      downloadUrl,
      season: parentSeason ?? parsedEp.season,
      episode: parentEpisode ?? parsedEp.episode,
      downloadCount: parentDownloads,
    });
  }

  return candidates;
}

export function buildOpenSubtitlesSearchRequest(
  target: SubtitleSearchTarget,
  apiKey: string,
  userAgent = DEFAULT_OPENSUBTITLES_USER_AGENT,
): SubtitleProviderRequest {
  const params = new Map<string, string>();
  const lang = normalizeSubtitleLang(target.lang, 'en');
  const queryOverride = target.queryOverride?.trim().toLowerCase() || '';
  const hasValidTmdb =
    !queryOverride && typeof target.tmdbId === 'number' && Number.isInteger(target.tmdbId) && target.tmdbId > 0;

  params.set('languages', lang);
  params.set('type', target.kind === 'episode' ? 'episode' : 'movie');

  if (target.kind === 'episode') {
    if (hasValidTmdb) {
      params.set('parent_tmdb_id', String(target.tmdbId));
    } else {
      const q = queryOverride || target.title.trim().toLowerCase();
      if (q) params.set('query', q);
    }
    if (typeof target.season === 'number' && target.season >= 0) {
      params.set('season_number', String(target.season));
    }
    if (typeof target.episode === 'number' && target.episode >= 0) {
      params.set('episode_number', String(target.episode));
    }
  } else {
    if (hasValidTmdb) {
      params.set('tmdb_id', String(target.tmdbId));
    } else {
      const q = queryOverride || target.title.trim().toLowerCase();
      if (q) params.set('query', q);
      if (!queryOverride && target.year && Number.isInteger(target.year)) {
        params.set('year', String(target.year));
      }
    }
  }

  // OpenSubtitles CDN requires alphabetically sorted lowercase query parameters.
  const url = new URL(`${OPENSUBTITLES_API_BASE}/subtitles`);
  for (const key of [...params.keys()].sort((a, b) => a.localeCompare(b))) {
    url.searchParams.set(key, params.get(key)!);
  }

  return {
    url: url.toString(),
    headers: {
      'Api-Key': apiKey.trim(),
      'User-Agent': userAgent.trim() || DEFAULT_OPENSUBTITLES_USER_AGENT,
      Accept: 'application/json',
    },
  };
}

export function parseOpenSubtitlesSearchResponse(
  body: unknown,
  fallbackLang = 'en',
): OnlineSubtitleCandidate[] {
  if (!body || typeof body !== 'object') return [];
  const rawList = (body as { data?: unknown }).data;
  if (!Array.isArray(rawList)) return [];

  const normFallback = normalizeSubtitleLang(fallbackLang, 'en');
  const candidates: OnlineSubtitleCandidate[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const attrs = (item as { attributes?: unknown }).attributes;
    if (!attrs || typeof attrs !== 'object') continue;
    const a = attrs as Record<string, unknown>;
    const files = Array.isArray(a.files) ? a.files : [];
    const firstFile = files[0] as Record<string, unknown> | undefined;
    const fileId = firstFile ? asNumberOrNull(firstFile.file_id) : null;
    if (fileId === null) continue;

    const feature = (a.feature_details && typeof a.feature_details === 'object')
      ? (a.feature_details as Record<string, unknown>)
      : null;
    const fileName = firstFile ? asString(firstFile.file_name) : '';
    const releaseName = asString(a.release) || fileName || 'Subtitle';
    const parsedEp = parseEpisodeFromName(releaseName);
    const lang = normalizeSubtitleLang(asString(a.language), normFallback);
    const hi = Boolean(a.hearing_impaired);
    const season = (feature ? asNumberOrNull(feature.season_number) : null) ?? parsedEp.season;
    const episode = (feature ? asNumberOrNull(feature.episode_number) : null) ?? parsedEp.episode;
    const downloadCount = asNumberOrNull(a.download_count) ?? 0;

    candidates.push({
      provider: 'opensubtitles',
      providerSubId: String(fileId),
      lang,
      label: formatOnlineSubtitleLabel(lang, hi),
      releaseName,
      hi,
      format: subtitleFormatFromName(fileName || releaseName, 'srt'),
      downloadUrl: null,
      season,
      episode,
      downloadCount,
    });
  }

  return candidates;
}

export function buildOpenSubtitlesDownloadRequest(
  fileId: string | number,
  apiKey: string,
  jwtToken?: string | null,
  userAgent = DEFAULT_OPENSUBTITLES_USER_AGENT,
): SubtitlePostRequest {
  const numericId = Number(fileId);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw new Error('Invalid OpenSubtitles file_id');
  }
  const headers: Record<string, string> = {
    'Api-Key': apiKey.trim(),
    'User-Agent': userAgent.trim() || DEFAULT_OPENSUBTITLES_USER_AGENT,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (jwtToken?.trim()) {
    headers.Authorization = `Bearer ${jwtToken.trim()}`;
  }
  return {
    url: `${OPENSUBTITLES_API_BASE}/download`,
    method: 'POST',
    headers,
    body: JSON.stringify({ file_id: numericId, sub_format: 'srt' }),
  };
}

function tokenizeRelease(value: string): Set<string> {
  const tokens = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !RELEASE_STOP_WORDS.has(t));
  return new Set(tokens);
}

function countTokenOverlap(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const token of a) {
    if (b.has(token)) count += 1;
  }
  return count;
}

export function rankSubtitleCandidates(
  candidates: readonly OnlineSubtitleCandidate[],
  target: SubtitleSearchTarget,
): OnlineSubtitleCandidate[] {
  const seen = new Set<string>();
  const targetTokens = tokenizeRelease(target.fileName ?? '');
  const wantSeason = target.kind === 'episode' && typeof target.season === 'number' ? target.season : null;
  const wantEpisode = target.kind === 'episode' && typeof target.episode === 'number' ? target.episode : null;

  const scored: Array<{ candidate: OnlineSubtitleCandidate; score: number }> = [];

  for (const candidate of candidates) {
    const key = `${candidate.provider}:${candidate.providerSubId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (wantSeason !== null && candidate.season !== null && candidate.season !== wantSeason) {
      continue;
    }
    if (wantEpisode !== null && candidate.episode !== null && candidate.episode !== wantEpisode) {
      continue;
    }

    let score = 0;
    if (wantSeason !== null && wantEpisode !== null) {
      if (candidate.season === wantSeason && candidate.episode === wantEpisode) {
        score += 1000;
      } else if (candidate.format === 'zip') {
        score += 100;
      }
    }

    if (candidate.format === 'srt' || candidate.format === 'vtt') {
      score += 200;
    }

    if (!candidate.hi) {
      score += 50;
    }

    if (targetTokens.size > 0) {
      score += countTokenOverlap(targetTokens, tokenizeRelease(candidate.releaseName)) * 30;
    }

    if (candidate.downloadCount > 0) {
      score += Math.min(40, Math.log10(candidate.downloadCount + 1) * 12);
    }

    scored.push({ candidate, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || b.candidate.downloadCount - a.candidate.downloadCount)
    .map((entry) => entry.candidate);
}

function hasZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === ZIP_MAGIC_0 &&
    bytes[1] === ZIP_MAGIC_1 &&
    bytes[2] === ZIP_MAGIC_2 &&
    bytes[3] === ZIP_MAGIC_3
  );
}

interface ZipCentralEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minOffset = Math.max(0, byteLength - 65557);
  for (let i = byteLength - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

function readZipDirectory(bytes: Uint8Array): ZipCentralEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(view, bytes.byteLength);
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: end of central directory not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries: ZipCentralEntry[] = [];
  let offset = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > bytes.byteLength) break;
    if (view.getUint32(offset, true) !== CD_HEADER_SIGNATURE) break;

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.byteLength) break;

    const name = decoder.decode(bytes.subarray(nameStart, nameEnd));
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    offset = nameEnd + extraLen + commentLen;
  }

  return entries;
}

async function inflateRawWithLimit(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const writePromise = writer.write(copy).then(() => writer.close());

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw new Error('Subtitle file exceeds maximum allowed size.');
      }
      chunks.push(value);
    }
    await writePromise;
  } catch (err) {
    await writePromise.catch(() => {});
    throw err;
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

function pickZipSubtitleEntry(
  entries: ZipCentralEntry[],
  preferredEpisode?: PreferredEpisode,
): ZipCentralEntry | null {
  const candidates = entries.filter((entry) => {
    const lower = entry.name.toLowerCase();
    if (lower.endsWith('/')) return false;
    if (lower.includes('__macosx/') || lower.split('/').pop()?.startsWith('._')) return false;
    return SUB_FILE_EXT.test(entry.name);
  });
  if (!candidates.length) return null;

  const wantSeason = typeof preferredEpisode?.season === 'number' ? preferredEpisode.season : null;
  const wantEpisode = typeof preferredEpisode?.episode === 'number' ? preferredEpisode.episode : null;
  if (wantSeason !== null && wantEpisode !== null) {
    const matched = candidates.find((entry) => {
      const parsed = parseEpisodeFromName(entry.name);
      return parsed.season === wantSeason && parsed.episode === wantEpisode;
    });
    if (matched) return matched;
  }

  const srt = candidates.find((entry) => /\.srt$/i.test(entry.name));
  return srt ?? candidates[0];
}

export async function extractSubtitleFromZip(
  bytes: Uint8Array,
  preferredEpisode?: PreferredEpisode,
): Promise<Uint8Array> {
  if (bytes.byteLength > MAX_ZIP_BYTES) {
    throw new Error('Subtitle archive exceeds maximum allowed size.');
  }
  const entries = readZipDirectory(bytes);
  const target = pickZipSubtitleEntry(entries, preferredEpisode);
  if (!target) {
    throw new Error('No .srt or .vtt subtitle file found inside archive.');
  }
  if (target.uncompressedSize > MAX_SUBTITLE_BYTES) {
    throw new Error('Subtitle file exceeds maximum allowed size.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lh = target.localHeaderOffset;
  if (lh + 30 > bytes.byteLength || view.getUint32(lh, true) !== LOCAL_HEADER_SIGNATURE) {
    throw new Error('Invalid ZIP archive: local file header not found.');
  }
  const localNameLen = view.getUint16(lh + 26, true);
  const localExtraLen = view.getUint16(lh + 28, true);
  const dataStart = lh + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + target.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new Error('Invalid ZIP archive: truncated file entry.');
  }

  const payload = bytes.subarray(dataStart, dataEnd);
  if (target.method === 0) {
    if (payload.byteLength > MAX_SUBTITLE_BYTES) {
      throw new Error('Subtitle file exceeds maximum allowed size.');
    }
    const out = new Uint8Array(payload.byteLength);
    out.set(payload);
    return out;
  }
  if (target.method === 8) {
    return inflateRawWithLimit(payload, MAX_SUBTITLE_BYTES);
  }
  throw new Error(`Unsupported ZIP compression method: ${target.method}`);
}

export function decodeSubtitleBytes(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252', { fatal: false }).decode(bytes);
  }
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
}

export async function extractAndValidateSubtitleText(
  bytes: Uint8Array,
  preferredEpisode?: PreferredEpisode,
): Promise<string> {
  const rawBytes = hasZipMagic(bytes)
    ? await extractSubtitleFromZip(bytes, preferredEpisode)
    : bytes;
  if (rawBytes.byteLength > MAX_SUBTITLE_BYTES) {
    throw new Error('Subtitle file exceeds maximum allowed size.');
  }

  const text = decodeSubtitleBytes(rawBytes);
  if (TEXT_ENCODER.encode(text).byteLength > MAX_SUBTITLE_BYTES) {
    throw new Error('Subtitle file exceeds maximum allowed size.');
  }
  if (!text || !text.includes('-->')) {
    throw new Error('Downloaded file does not contain valid subtitle cues.');
  }
  return text;
}
