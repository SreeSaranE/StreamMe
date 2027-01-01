import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import type { Movie, Progress } from '@shared/types';

export const DOWNLOADS_STORAGE_KEY = 'streamme:downloads:v1';
export const PENDING_PROGRESS_STORAGE_KEY = 'streamme:pendingProgress:v1';
export const PENDING_DELETES_STORAGE_KEY = 'streamme:pendingDeletes:v1';
export const STORAGE_SAFETY_BUFFER_BYTES = 100 * 1024 * 1024; // 100 MB

export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'completed' | 'error';

export interface DownloadSelection {
  audioTrackIds: string[];
  subtitleTrackIds: string[];
}

export interface DownloadedAudioFile {
  id: string;
  label: string;
  lang: string;
  mime_type: string;
  size: number;
  localUri: string;
}

export interface DownloadedSubtitleFile {
  id: string;
  label: string;
  lang: string;
  localUri: string;
}

export interface DownloadRecord {
  driveFileId: string;
  movie: Movie;
  status: DownloadStatus;
  videoUri: string;
  videoDownloaded?: boolean;
  posterUri: string | null;
  audioTracks: Record<string, DownloadedAudioFile>;
  subtitles: Record<string, DownloadedSubtitleFile>;
  selectedAudioIds: string[];
  selectedSubtitleIds: string[];
  bytesWritten: number;
  totalBytes: number;
  resumeData?: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
}

export function getDownloadsRootDir(): string {
  return `${FileSystem.documentDirectory ?? ''}downloads/`;
}

export function sanitizePathSegment(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function getDownloadDir(driveFileId: string): string {
  return `${getDownloadsRootDir()}${sanitizePathSegment(driveFileId)}/`;
}

export function getVideoExtension(movie: Movie): string {
  const name = movie.name ?? '';
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < name.length - 1) {
    const ext = name.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (ext && ext.length <= 5) return ext;
  }
  const mime = (movie.mime_type || '').toLowerCase();
  if (mime.includes('matroska') || mime.includes('mkv')) return 'mkv';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('quicktime')) return 'mov';
  if (mime.includes('x-msvideo') || mime.includes('avi')) return 'avi';
  return 'mp4';
}

export function getAudioExtension(mimeType: string): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('ogg') || mime.includes('opus')) return 'ogg';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('webm')) return 'webm';
  return 'm4a';
}

export function getPosterExtension(mimeType: string | null): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  return 'jpg';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(gb < 10 ? 2 : 1)} GB`;
}

export function estimateDownloadSize(movie: Movie, selection: DownloadSelection): number {
  let total = Math.max(0, movie.size || 0);
  const selected = new Set(selection.audioTrackIds);
  for (const track of movie.audio_tracks ?? []) {
    if (selected.has(track.id)) {
      total += Math.max(0, track.size || 0);
    }
  }
  return total;
}

export async function getFreeDiskStorageBytes(): Promise<number | null> {
  try {
    const free = await FileSystem.getFreeDiskStorageAsync();
    return Number.isFinite(free) && free >= 0 ? free : null;
  } catch {
    return null;
  }
}

export async function loadDownloadManifest(): Promise<Record<string, DownloadRecord>> {
  try {
    const raw = await AsyncStorage.getItem(DOWNLOADS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, DownloadRecord>;
  } catch {
    return {};
  }
}

export async function saveDownloadManifest(
  records: Record<string, DownloadRecord>,
): Promise<void> {
  try {
    await AsyncStorage.setItem(DOWNLOADS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage write errors.
  }
}

async function fileExists(uri: string): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return Boolean(info.exists && !info.isDirectory);
  } catch {
    return false;
  }
}

export async function reconcileDownloadsWithDisk(
  records: Record<string, DownloadRecord>,
): Promise<Record<string, DownloadRecord>> {
  const next: Record<string, DownloadRecord> = {};

  for (const [id, record] of Object.entries(records)) {
    if (!record || !record.driveFileId || !record.movie) continue;

    if (record.status === 'completed') {
      const hasVideo = await fileExists(record.videoUri);
      if (!hasVideo) {
        await deleteDownloadFiles(record.driveFileId);
        continue;
      }

      const posterUri =
        record.posterUri && (await fileExists(record.posterUri)) ? record.posterUri : null;

      const audioTracks: Record<string, DownloadedAudioFile> = {};
      for (const [trackId, track] of Object.entries(record.audioTracks ?? {})) {
        if (track?.localUri && (await fileExists(track.localUri))) {
          audioTracks[trackId] = track;
        }
      }

      const subtitles: Record<string, DownloadedSubtitleFile> = {};
      for (const [subId, sub] of Object.entries(record.subtitles ?? {})) {
        if (sub?.localUri && (await fileExists(sub.localUri))) {
          subtitles[subId] = sub;
        }
      }

      next[id] = {
        ...record,
        videoDownloaded: true,
        posterUri,
        audioTracks,
        subtitles,
      };
      continue;
    }

    if (record.status === 'downloading' || record.status === 'queued') {
      next[id] = {
        ...record,
        status: 'paused',
        error: undefined,
      };
      continue;
    }

    next[id] = record;
  }

  return next;
}

export async function deleteDownloadFiles(driveFileId: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(getDownloadDir(driveFileId), { idempotent: true });
  } catch {
    // Ignore delete failures.
  }
}

export async function clearAllDownloadsOnDisk(): Promise<void> {
  await Promise.allSettled([
    FileSystem.deleteAsync(getDownloadsRootDir(), { idempotent: true }),
    AsyncStorage.removeItem(DOWNLOADS_STORAGE_KEY),
  ]);
}

export async function loadPendingProgress(): Promise<Record<string, Progress>> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, Progress>;
  } catch {
    return {};
  }
}

export async function savePendingProgress(map: Record<string, Progress>): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_PROGRESS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage write errors.
  }
}

export async function clearPendingProgress(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_PROGRESS_STORAGE_KEY);
  } catch {
    // Ignore storage remove errors.
  }
}

export async function loadPendingDeletes(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_DELETES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

export async function savePendingDeletes(ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_DELETES_STORAGE_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Ignore storage write errors.
  }
}

export async function clearPendingDeletes(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_DELETES_STORAGE_KEY);
  } catch {
    // Ignore storage remove errors.
  }
}
