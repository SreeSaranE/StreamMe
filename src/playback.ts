import type { SubtitleTrack } from './api.ts';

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

export function resolveSubtitles(movie: {
  subtitle_file_id: string | null;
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
