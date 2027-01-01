import type { SubtitleTrack } from './types';

const NATIVE_LANG_NAMES: Record<string, string> = {
  en: 'English',
  eng: 'English',
  hi: 'Hindi',
  hin: 'Hindi',
  ta: 'Tamil',
  tam: 'Tamil',
  te: 'Telugu',
  tel: 'Telugu',
  ml: 'Malayalam',
  mal: 'Malayalam',
  kn: 'Kannada',
  kan: 'Kannada',
  bn: 'Bengali',
  ben: 'Bengali',
  mr: 'Marathi',
  mar: 'Marathi',
  pa: 'Punjabi',
  pan: 'Punjabi',
  ur: 'Urdu',
  urd: 'Urdu',
  es: 'Spanish',
  spa: 'Spanish',
  fr: 'French',
  fra: 'French',
  fre: 'French',
  de: 'German',
  deu: 'German',
  ger: 'German',
  it: 'Italian',
  ita: 'Italian',
  pt: 'Portuguese',
  por: 'Portuguese',
  ja: 'Japanese',
  jpn: 'Japanese',
  ko: 'Korean',
  kor: 'Korean',
  zh: 'Chinese',
  zho: 'Chinese',
  chi: 'Chinese',
  ru: 'Russian',
  rus: 'Russian',
  ar: 'Arabic',
  ara: 'Arabic',
  tr: 'Turkish',
  tur: 'Turkish',
  th: 'Thai',
  tha: 'Thai',
  vi: 'Vietnamese',
  vie: 'Vietnamese',
  id: 'Indonesian',
  ind: 'Indonesian',
  nl: 'Dutch',
  nld: 'Dutch',
  dut: 'Dutch',
  pl: 'Polish',
  pol: 'Polish',
  sv: 'Swedish',
  swe: 'Swedish',
  no: 'Norwegian',
  nor: 'Norwegian',
  da: 'Danish',
  dan: 'Danish',
  fi: 'Finnish',
  fin: 'Finnish',
};

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export function resolveSubtitles(movie: {
  subtitle_file_id?: string | null;
  subtitles?: SubtitleTrack[] | null;
}): SubtitleTrack[] {
  if (Array.isArray(movie.subtitles) && movie.subtitles.length > 0) {
    return movie.subtitles;
  }
  if (movie.subtitle_file_id) {
    return [{ id: movie.subtitle_file_id, lang: 'en', label: 'Subtitles' }];
  }
  return [];
}

export function formatNativeAudioLabel(
  label: string | undefined,
  language: string | undefined,
  index: number,
): string {
  const trimmedLabel = label?.trim();
  if (trimmedLabel) return trimmedLabel;
  const code = language?.trim().toLowerCase().split(/[-_]/)[0];
  if (code) {
    if (NATIVE_LANG_NAMES[code]) return NATIVE_LANG_NAMES[code];
    if (code !== 'und') return code.toUpperCase();
  }
  return `Track ${index + 1}`;
}

export function srtToVtt(text: string): string {
  const body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (body.startsWith('WEBVTT')) return body;
  return 'WEBVTT\n\n' + body.replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2');
}

export function parseSubtitleTimestamp(raw: string): number | null {
  const match = raw.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{3})$/);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4]);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(millis) ||
    minutes >= 60 ||
    seconds >= 60
  ) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?(?:i|b|u|s|em|strong|font|c|v|lang|ruby|rt)(?:\.[^>\s]+)*(?:\s+[^>]*)?>/gi, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

export function parseSubtitleCues(text: string): SubtitleCue[] {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    if (!lines.length) continue;

    const first = lines[0].trim();
    if (
      first === 'WEBVTT' ||
      first.startsWith('WEBVTT ') ||
      first.startsWith('WEBVTT\t') ||
      first === 'NOTE' ||
      first.startsWith('NOTE ') ||
      first === 'STYLE' ||
      first === 'REGION'
    ) {
      continue;
    }

    let timingIndex = lines.findIndex((line) => line.includes('-->'));
    if (timingIndex < 0) continue;

    const timingLine = lines[timingIndex].trim();
    const arrowIdx = timingLine.indexOf('-->');
    if (arrowIdx < 0) continue;

    const startRaw = timingLine.slice(0, arrowIdx).trim();
    const afterArrow = timingLine.slice(arrowIdx + 3).trim();
    const endRaw = afterArrow.split(/\s+/)[0] ?? '';

    const start = parseSubtitleTimestamp(startRaw);
    const end = parseSubtitleTimestamp(endRaw);
    if (start === null || end === null || end <= start) continue;

    const cueBody = cleanCueText(lines.slice(timingIndex + 1).join('\n'));
    if (!cueBody) continue;

    cues.push({ start, end, text: cueBody });
  }

  return cues.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function findActiveSubtitleCue(cues: readonly SubtitleCue[], currentTime: number): string {
  if (!cues.length || !Number.isFinite(currentTime)) return '';
  const active: string[] = [];
  for (const cue of cues) {
    if (cue.start > currentTime) break;
    if (currentTime <= cue.end) active.push(cue.text);
  }
  return active.join('\n');
}

export const isFinished = (position: number, duration: number) => position / duration >= 0.95;

export function resumeAt(saved: number | undefined, duration: number): number {
  if (!saved || saved < 10 || isFinished(saved, duration)) return 0;
  return saved;
}

export function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatDuration(seconds: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 1) return '<1m';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export interface AudioSyncState {
  videoBuffering: boolean;
  audioBuffering: boolean;
  resumeAfterAudio: boolean;
}

export function initialAudioSyncState(): AudioSyncState {
  return {
    videoBuffering: true,
    audioBuffering: false,
    resumeAfterAudio: false,
  };
}

export function isPlayerBuffering(state: AudioSyncState): boolean {
  return state.videoBuffering || state.audioBuffering;
}

export function isInternalAudioPause(state: AudioSyncState): boolean {
  return state.audioBuffering && state.resumeAfterAudio;
}

export function onSelectSidecarAudio(
  state: AudioSyncState,
  videoPlaying: boolean,
): { state: AudioSyncState; pauseVideo: boolean } {
  return {
    state: {
      ...state,
      audioBuffering: true,
      resumeAfterAudio: videoPlaying || state.resumeAfterAudio,
    },
    pauseVideo: videoPlaying,
  };
}

export function onSelectDefaultAudio(
  state: AudioSyncState,
): { state: AudioSyncState; resumeVideo: boolean } {
  return {
    state: {
      ...state,
      audioBuffering: false,
      resumeAfterAudio: false,
    },
    resumeVideo: state.resumeAfterAudio,
  };
}

export function onAudioWaiting(
  state: AudioSyncState,
  videoPlaying: boolean,
): { state: AudioSyncState; pauseVideo: boolean } {
  return {
    state: {
      ...state,
      audioBuffering: true,
      resumeAfterAudio: videoPlaying || state.resumeAfterAudio,
    },
    pauseVideo: videoPlaying,
  };
}

export function onAudioReady(
  state: AudioSyncState,
  videoPaused: boolean,
): { state: AudioSyncState; resumeBoth: boolean; playAudioOnly: boolean } {
  if (state.resumeAfterAudio) {
    return {
      state: {
        ...state,
        audioBuffering: false,
        resumeAfterAudio: false,
      },
      resumeBoth: true,
      playAudioOnly: false,
    };
  }
  return {
    state: {
      ...state,
      audioBuffering: false,
      resumeAfterAudio: false,
    },
    resumeBoth: false,
    playAudioOnly: !videoPaused,
  };
}

export function onAudioError(
  state: AudioSyncState,
  videoPlaying: boolean,
): { state: AudioSyncState; resumeVideo: boolean } {
  return {
    state: {
      ...state,
      audioBuffering: false,
      resumeAfterAudio: false,
    },
    resumeVideo: state.resumeAfterAudio || videoPlaying,
  };
}

export function onTogglePlayWhileAudioBuffering(
  state: AudioSyncState,
): { state: AudioSyncState; nextPlaying: boolean } {
  const nextPlaying = !state.resumeAfterAudio;
  return {
    state: {
      ...state,
      resumeAfterAudio: nextPlaying,
    },
    nextPlaying,
  };
}

type VideoTapAction = 'close-menus' | 'toggle-play' | 'show-controls' | 'hide-controls';

export function isTouchPointer(pointerType: string | undefined): boolean {
  return pointerType === 'touch' || pointerType === 'pen';
}

export function resolveVideoSurfaceTap(input: {
  pointerType?: string;
  controlsVisible: boolean;
  playing: boolean;
  menuOpen: boolean;
}): VideoTapAction {
  if (input.menuOpen) return 'close-menus';
  if (!isTouchPointer(input.pointerType)) return 'toggle-play';
  if (!input.controlsVisible) return 'show-controls';
  if (input.playing) return 'hide-controls';
  return 'show-controls';
}

export function computeScrubPosition(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  duration: number,
): { pct: number; time: number } | null {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(rectWidth) || rectWidth <= 0) {
    return null;
  }
  const ratio = Math.max(0, Math.min(1, (clientX - rectLeft) / rectWidth));
  return { pct: ratio * 100, time: ratio * duration };
}

export function stepVolume(
  currentVolume: number,
  muted: boolean,
  delta: number,
): { volume: number; muted: boolean } {
  const base = muted ? 0 : currentVolume;
  const next = Math.round(Math.max(0, Math.min(1, base + delta)) * 100) / 100;
  return { volume: next, muted: next === 0 };
}

export type TapSkipZone = 'left' | 'center' | 'right';

export function getTapSkipZone(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
): TapSkipZone {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) return 'center';
  const ratio = (clientX - rectLeft) / rectWidth;
  if (ratio < 0.35) return 'left';
  if (ratio > 0.65) return 'right';
  return 'center';
}

export function shouldShowUpNextPrompt(
  currentTime: number,
  duration: number,
  hasNext: boolean,
  dismissed: boolean,
  ended: boolean,
): boolean {
  if (!hasNext || dismissed) return false;
  if (ended) return true;
  if (!Number.isFinite(duration) || duration < 30 || !Number.isFinite(currentTime)) return false;
  return duration - currentTime <= 15;
}

export interface LockableScreenOrientation {
  lock?: (orientation: 'landscape' | 'portrait' | 'natural' | 'any') => Promise<void>;
  unlock?: () => void;
}

export function shouldLockLandscapeOnFullscreen(input: {
  touchMode: boolean;
  viewportWidth: number;
  viewportHeight: number;
}): boolean {
  if (input.touchMode) return true;
  return Number.isFinite(input.viewportWidth) && input.viewportWidth > 0 && input.viewportWidth <= 900;
}

export async function lockLandscapeOrientation(
  orientation: LockableScreenOrientation | null | undefined,
): Promise<boolean> {
  if (typeof orientation?.lock !== 'function') return false;
  try {
    await orientation.lock('landscape');
    return true;
  } catch {
    return false;
  }
}

export function unlockScreenOrientation(
  orientation: LockableScreenOrientation | null | undefined,
): void {
  try {
    orientation?.unlock?.();
  } catch {
    // Ignore unsupported or rejected unlock calls.
  }
}

export function buildLocalSubtitleFilename(
  movie: { name?: string | null; title: string; year?: number | null },
  track: { lang?: string | null; label?: string | null },
  content: string,
  driveFileName?: string | null,
): string {
  const sourceName = (driveFileName?.trim() || movie.name?.trim() || '');
  const rawStem = sourceName
    ? sourceName.replace(/\.[^.]+$/, '')
    : movie.year
      ? `${movie.title} (${movie.year})`
      : movie.title;

  const stem =
    rawStem
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim() || 'subtitle';

  const suffixParts: string[] = [];
  const lang = (track.lang ?? '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (lang && lang !== 'und') suffixParts.push(lang);
  if (/\(HI\)/i.test(track.label ?? '')) suffixParts.push('hi');

  const ext = /^\uFEFF?\s*WEBVTT(?:\s|$)/i.test(content) ? 'vtt' : 'srt';
  return `${[stem, ...suffixParts].join('.')}.${ext}`;
}
