import * as FileSystem from 'expo-file-system/legacy';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  driveMediaUrl,
  extractCachedSubtitleId,
  isOnlineSubtitleId,
} from '@shared/api-core';
import { resolveSubtitles } from '@shared/playback';
import type { Movie } from '@shared/types';
import { DownloadOptionsModal } from '@/components/DownloadOptionsModal';
import { fetchCachedSubtitles, fetchCachedSubtitleText } from '@/lib/api';
import {
  clearAllDownloadsOnDisk,
  deleteDownloadFiles,
  estimateDownloadSize,
  getAudioExtension,
  getDownloadDir,
  getFreeDiskStorageBytes,
  getPosterExtension,
  getVideoExtension,
  loadDownloadManifest,
  reconcileDownloadsWithDisk,
  sanitizePathSegment,
  saveDownloadManifest,
  STORAGE_SAFETY_BUFFER_BYTES,
  type DownloadedAudioFile,
  type DownloadedSubtitleFile,
  type DownloadRecord,
  type DownloadSelection,
} from '@/lib/downloads';
import { useAuth } from './AuthContext';
import { useLibrary } from './LibraryContext';

const KEEP_AWAKE_TAG = 'streamme-download';
const PROGRESS_THROTTLE_MS = 250;

const STATUS_ORDER: Record<DownloadRecord['status'], number> = {
  downloading: 0,
  queued: 1,
  paused: 2,
  error: 3,
  completed: 4,
};

interface DownloadsContextValue {
  downloads: Record<string, DownloadRecord>;
  downloadsList: DownloadRecord[];
  completedDownloads: DownloadRecord[];
  activeCount: number;
  totalBytesUsed: number;
  loaded: boolean;
  getDownload: (driveFileId: string) => DownloadRecord | undefined;
  getCompletedDownload: (driveFileId: string) => DownloadRecord | undefined;
  openDownloadModal: (movie: Movie) => void;
  startDownload: (movie: Movie, selection: DownloadSelection) => void;
  pauseDownload: (driveFileId: string) => Promise<void>;
  resumeDownload: (driveFileId: string) => void;
  cancelDownload: (driveFileId: string) => Promise<void>;
  removeDownload: (driveFileId: string) => Promise<void>;
  removeDownloads: (driveFileIds: string[]) => Promise<void>;
  removeAllDownloads: () => Promise<void>;
}

const DownloadsContext = createContext<DownloadsContextValue | null>(null);

async function fileExists(uri: string): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return Boolean(info.exists && !info.isDirectory);
  } catch {
    return false;
  }
}

export function DownloadsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { refreshDriveToken } = useLibrary();
  const userId = session?.user?.id ?? null;

  const [downloads, setDownloads] = useState<Record<string, DownloadRecord>>({});
  const [loaded, setLoaded] = useState(false);
  const [modalState, setModalState] = useState<{
    movie: Movie;
    initialSelection?: DownloadSelection;
  } | null>(null);

  const downloadsRef = useRef<Record<string, DownloadRecord>>({});
  downloadsRef.current = downloads;

  const runningIdRef = useRef<string | null>(null);
  const activeRunPromiseRef = useRef<Promise<void> | null>(null);
  const activePhaseRef = useRef<'video' | 'audio' | null>(null);
  const activeResumableRef = useRef<FileSystem.DownloadResumable | null>(null);
  const controlActionRef = useRef<Map<string, 'pause' | 'cancel'>>(new Map());
  const lastProgressEmitRef = useRef(0);
  const processQueueRef = useRef<() => void>(() => {});
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const hadUserRef = useRef(false);

  const commitState = useCallback(
    (next: Record<string, DownloadRecord>, persist = true) => {
      downloadsRef.current = next;
      setDownloads(next);
      if (persist) {
        void saveDownloadManifest(next);
      }
    },
    [],
  );

  const updateRecord = useCallback(
    (
      driveFileId: string,
      updater: (prev: DownloadRecord) => DownloadRecord,
      persist = true,
    ) => {
      const prevMap = downloadsRef.current;
      const existing = prevMap[driveFileId];
      if (!existing) return;
      const updated = updater(existing);
      const next = { ...prevMap, [driveFileId]: updated };
      commitState(next, persist);
    },
    [commitState],
  );

  const removeRecord = useCallback(
    (driveFileId: string) => {
      const prevMap = downloadsRef.current;
      if (!prevMap[driveFileId]) return;
      const next = { ...prevMap };
      delete next[driveFileId];
      commitState(next, true);
    },
    [commitState],
  );

  // Load and reconcile manifest when user signs in; wipe on sign out.
  useEffect(() => {
    if (!userId) {
      if (hadUserRef.current) {
        hadUserRef.current = false;
        const activeId = runningIdRef.current;
        const activeRun = activeRunPromiseRef.current;
        if (activeId) {
          controlActionRef.current.set(activeId, 'cancel');
          activeResumableRef.current?.cancelAsync().catch(() => {});
        }
        commitState({}, false);
        void (async () => {
          if (activeRun) {
            await activeRun.catch(() => {});
          }
          await clearAllDownloadsOnDisk();
        })();
      } else {
        commitState({}, false);
      }
      setLoaded(true);
      return;
    }

    hadUserRef.current = true;
    let active = true;
    setLoaded(false);

    (async () => {
      const raw = await loadDownloadManifest();
      const reconciled = await reconcileDownloadsWithDisk(raw);
      if (!active) return;
      commitState(reconciled, true);
      setLoaded(true);
    })();

    return () => {
      active = false;
    };
  }, [userId, commitState]);

  const runDownload = useCallback(
    async (driveFileId: string) => {
      const initial = downloadsRef.current[driveFileId];
      if (!initial) return;

      const isAborted = () => {
        const action = controlActionRef.current.get(driveFileId);
        return action === 'pause' || action === 'cancel' || !userIdRef.current;
      };

      const finishIfAborted = async (resumeData?: string) => {
        const action = controlActionRef.current.get(driveFileId);
        controlActionRef.current.delete(driveFileId);
        if (action === 'cancel' || !userIdRef.current) {
          removeRecord(driveFileId);
          await deleteDownloadFiles(driveFileId);
          return true;
        }
        if (action === 'pause') {
          const isVideoPhase = activePhaseRef.current === 'video';
          updateRecord(driveFileId, (prev) => ({
            ...prev,
            status: 'paused',
            resumeData: isVideoPhase ? (resumeData ?? prev.resumeData) : prev.resumeData,
            error: undefined,
          }));
          return true;
        }
        return false;
      };

      runningIdRef.current = driveFileId;
      controlActionRef.current.delete(driveFileId);
      updateRecord(driveFileId, (prev) => ({ ...prev, status: 'downloading', error: undefined }));

      try {
        await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});

        const current0 = downloadsRef.current[driveFileId];
        if (!current0) return;

        const dir = getDownloadDir(driveFileId);
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true });

        if (isAborted()) {
          await finishIfAborted();
          return;
        }

        // Check available space before starting remaining download.
        const freeBytes = await getFreeDiskStorageBytes();
        const remainingBytes = Math.max(0, current0.totalBytes - current0.bytesWritten);
        if (freeBytes !== null && remainingBytes + STORAGE_SAFETY_BUFFER_BYTES > freeBytes) {
          updateRecord(driveFileId, (prev) => ({
            ...prev,
            status: 'error',
            error: 'Not enough storage space on this device.',
          }));
          return;
        }

        let token = await refreshDriveToken(false);
        if (isAborted()) {
          await finishIfAborted();
          return;
        }

        // Helper for authenticated Drive resumable downloads with 401 retry.
        const downloadResumableFile = async (
          url: string,
          destUri: string,
          existingResumeData: string | undefined,
          onBytes: (written: number, expected: number) => void,
        ): Promise<{ status: number; uri: string; totalWritten: number } | null> => {
          let retriedAuth = false;
          let resumeState = existingResumeData;

          for (;;) {
            const headers = { Authorization: `Bearer ${token.value}` };
            const resumable = FileSystem.createDownloadResumable(
              url,
              destUri,
              { headers },
              (dp) => {
                const now = Date.now();
                if (now - lastProgressEmitRef.current >= PROGRESS_THROTTLE_MS) {
                  lastProgressEmitRef.current = now;
                  onBytes(dp.totalBytesWritten, dp.totalBytesExpectedToWrite);
                }
              },
              resumeState,
            );
            activeResumableRef.current = resumable;

            let result: FileSystem.FileSystemDownloadResult | undefined;
            try {
              result = resumeState
                ? await resumable.resumeAsync()
                : await resumable.downloadAsync();
            } catch (err) {
              activeResumableRef.current = null;
              if (isAborted()) {
                const saved = resumable.savable();
                await finishIfAborted(saved.resumeData);
                return null;
              }
              if (resumeState && !retriedAuth) {
                retriedAuth = true;
                resumeState = undefined;
                token = await refreshDriveToken(true, token.value);
                continue;
              }
              throw err;
            }

            activeResumableRef.current = null;

            if (isAborted() || !result) {
              const saved = resumable.savable();
              await finishIfAborted(saved.resumeData);
              return null;
            }

            if (result.status === 401 && !retriedAuth) {
              retriedAuth = true;
              resumeState = undefined;
              await FileSystem.deleteAsync(destUri, { idempotent: true }).catch(() => {});
              token = await refreshDriveToken(true, token.value);
              continue;
            }

            if (result.status < 200 || result.status >= 300) {
              await FileSystem.deleteAsync(destUri, { idempotent: true }).catch(() => {});
              throw new Error(`Download failed (HTTP ${result.status}).`);
            }

            let actualSize = 0;
            try {
              const info = await FileSystem.getInfoAsync(result.uri);
              if (info.exists && !info.isDirectory && typeof info.size === 'number') {
                actualSize = info.size;
              }
            } catch {
              // Fall back to estimated size.
            }

            return { status: result.status, uri: result.uri, totalWritten: actualSize };
          }
        };

        // 1. Main video file
        const record1 = downloadsRef.current[driveFileId];
        if (!record1) return;
        const movie = record1.movie;
        const selectedAudioSet = new Set(record1.selectedAudioIds);
        const selectedAudioEstimate = (movie.audio_tracks ?? [])
          .filter((t) => selectedAudioSet.has(t.id))
          .reduce((sum, t) => sum + Math.max(0, t.size || 0), 0);
        const videoEstimate = Math.max(0, movie.size || 0);
        let videoBytes = videoEstimate;

        const videoAlreadyExists = record1.videoDownloaded && (await fileExists(record1.videoUri));
        if (!videoAlreadyExists) {
          activePhaseRef.current = 'video';
          const videoResult = await downloadResumableFile(
            driveMediaUrl(movie.drive_file_id),
            record1.videoUri,
            record1.resumeData,
            (written, expected) => {
              const videoTotal = expected > 0 ? expected : videoEstimate;
              updateRecord(
                driveFileId,
                (prev) => ({
                  ...prev,
                  bytesWritten: written,
                  totalBytes: videoTotal + selectedAudioEstimate,
                }),
                false,
              );
            },
          );
          activePhaseRef.current = null;
          if (!videoResult) return;
          if (videoResult.totalWritten > 0) {
            videoBytes = videoResult.totalWritten;
          }
          updateRecord(driveFileId, (prev) => ({
            ...prev,
            videoUri: videoResult.uri,
            videoDownloaded: true,
            resumeData: undefined,
            bytesWritten: videoBytes,
            totalBytes: videoBytes + selectedAudioEstimate,
          }));
        } else {
          try {
            const info = await FileSystem.getInfoAsync(record1.videoUri);
            if (info.exists && !info.isDirectory && typeof info.size === 'number' && info.size > 0) {
              videoBytes = info.size;
            }
          } catch {
            // Fall back to estimated size.
          }
        }

        if (isAborted()) {
          await finishIfAborted();
          return;
        }

        // 2. Poster image (best-effort)
        const record2 = downloadsRef.current[driveFileId];
        if (record2 && !record2.posterUri) {
          try {
            let posterUri: string | null = null;
            if (movie.poster_file_id && movie.poster_mime_type) {
              const dest = `${dir}poster.${getPosterExtension(movie.poster_mime_type)}`;
              let res = await FileSystem.downloadAsync(driveMediaUrl(movie.poster_file_id), dest, {
                headers: { Authorization: `Bearer ${token.value}` },
              });
              if (res.status === 401) {
                token = await refreshDriveToken(true, token.value);
                res = await FileSystem.downloadAsync(driveMediaUrl(movie.poster_file_id), dest, {
                  headers: { Authorization: `Bearer ${token.value}` },
                });
              }
              if (res.status >= 200 && res.status < 300) {
                posterUri = res.uri;
              }
            } else {
              const extUrl = movie.poster_url || movie.series_poster_url;
              if (extUrl) {
                const dest = `${dir}poster.jpg`;
                const res = await FileSystem.downloadAsync(extUrl, dest);
                if (res.status >= 200 && res.status < 300) {
                  posterUri = res.uri;
                }
              }
            }
            if (posterUri && !isAborted()) {
              updateRecord(driveFileId, (prev) => ({ ...prev, posterUri }));
            }
          } catch {
            // Poster download is best-effort.
          }
        }

        if (isAborted()) {
          await finishIfAborted();
          return;
        }

        // 3. Selected subtitles (Drive sidecars + cached online subtitles)
        const record3 = downloadsRef.current[driveFileId];
        if (record3) {
          const driveSubs = resolveSubtitles(movie);
          const cachedOnline = await fetchCachedSubtitles(driveFileId).catch(() => []);
          const seenSubIds = new Set(driveSubs.map((s) => s.id));
          const allSubs = [...driveSubs, ...cachedOnline.filter((s) => !seenSubIds.has(s.id))];
          const wantedSubIds = new Set(record3.selectedSubtitleIds);
          const targetSubs = allSubs.filter((s) => wantedSubIds.has(s.id));
          const downloadedSubs: Record<string, DownloadedSubtitleFile> = {
            ...record3.subtitles,
          };

          for (const sub of targetSubs) {
            if (isAborted()) {
              await finishIfAborted();
              return;
            }
            if (downloadedSubs[sub.id]?.localUri && (await fileExists(downloadedSubs[sub.id].localUri))) {
              continue;
            }
            try {
              if (isOnlineSubtitleId(sub.id)) {
                const cacheId = sub.cacheId ?? extractCachedSubtitleId(sub.id);
                if (!cacheId) continue;
                const text = await fetchCachedSubtitleText(cacheId);
                if (!text) continue;
                const dest = `${dir}sub_${sanitizePathSegment(sub.id)}.srt`;
                await FileSystem.writeAsStringAsync(dest, text);
                downloadedSubs[sub.id] = {
                  id: sub.id,
                  label: sub.label,
                  lang: sub.lang,
                  localUri: dest,
                };
                if (!isAborted()) {
                  updateRecord(driveFileId, (prev) => ({
                    ...prev,
                    subtitles: { ...downloadedSubs },
                  }));
                }
                continue;
              }

              const dest = `${dir}sub_${sanitizePathSegment(sub.id)}.vtt`;
              let res = await FileSystem.downloadAsync(driveMediaUrl(sub.id), dest, {
                headers: { Authorization: `Bearer ${token.value}` },
              });
              if (res.status === 401) {
                token = await refreshDriveToken(true, token.value);
                res = await FileSystem.downloadAsync(driveMediaUrl(sub.id), dest, {
                  headers: { Authorization: `Bearer ${token.value}` },
                });
              }
              if (res.status >= 200 && res.status < 300) {
                downloadedSubs[sub.id] = {
                  id: sub.id,
                  label: sub.label,
                  lang: sub.lang,
                  localUri: res.uri,
                };
                if (!isAborted()) {
                  updateRecord(driveFileId, (prev) => ({
                    ...prev,
                    subtitles: { ...downloadedSubs },
                  }));
                }
              }
            } catch {
              // Individual subtitle failure should not abort the video download.
            }
          }
        }

        if (isAborted()) {
          await finishIfAborted();
          return;
        }

        // 4. Selected sidecar audio tracks
        const record4 = downloadsRef.current[driveFileId];
        let audioBytesSum = 0;
        if (record4) {
          const allAudio = movie.audio_tracks ?? [];
          const wantedAudioIds = new Set(record4.selectedAudioIds);
          const targetAudio = allAudio.filter((a) => wantedAudioIds.has(a.id));
          const downloadedAudio: Record<string, DownloadedAudioFile> = {
            ...record4.audioTracks,
          };

          for (const track of targetAudio) {
            if (isAborted()) {
              await finishIfAborted();
              return;
            }
            const existingAudio = downloadedAudio[track.id];
            if (existingAudio?.localUri && (await fileExists(existingAudio.localUri))) {
              audioBytesSum += Math.max(0, existingAudio.size || track.size || 0);
              continue;
            }

            const dest = `${dir}audio_${sanitizePathSegment(track.id)}.${getAudioExtension(track.mime_type)}`;
            const priorBytes = videoBytes + audioBytesSum;
            activePhaseRef.current = 'audio';
            const audioRes = await downloadResumableFile(
              driveMediaUrl(track.id),
              dest,
              undefined,
              (written) => {
                updateRecord(
                  driveFileId,
                  (prev) => ({
                    ...prev,
                    bytesWritten: priorBytes + written,
                  }),
                  false,
                );
              },
            );
            activePhaseRef.current = null;
            if (!audioRes) return;

            const actualAudioSize = audioRes.totalWritten || track.size || 0;
            audioBytesSum += actualAudioSize;
            downloadedAudio[track.id] = {
              id: track.id,
              label: track.label,
              lang: track.lang,
              mime_type: track.mime_type,
              size: actualAudioSize,
              localUri: audioRes.uri,
            };
            updateRecord(driveFileId, (prev) => ({
              ...prev,
              audioTracks: { ...downloadedAudio },
              bytesWritten: videoBytes + audioBytesSum,
            }));
          }
        }

        if (isAborted()) {
          await finishIfAborted();
          return;
        }

        const finalBytes = Math.max(videoBytes + audioBytesSum, 0);
        updateRecord(driveFileId, (prev) => ({
          ...prev,
          status: 'completed',
          videoDownloaded: true,
          bytesWritten: finalBytes,
          totalBytes: finalBytes,
          resumeData: undefined,
          error: undefined,
          completedAt: new Date().toISOString(),
        }));
      } catch (e) {
        if (await finishIfAborted()) return;
        updateRecord(driveFileId, (prev) => ({
          ...prev,
          status: 'error',
          error: e instanceof Error ? e.message : 'Download failed.',
        }));
      } finally {
        activePhaseRef.current = null;
        activeResumableRef.current = null;
        runningIdRef.current = null;
        activeRunPromiseRef.current = null;
        controlActionRef.current.delete(driveFileId);
        deactivateKeepAwake(KEEP_AWAKE_TAG);
        processQueueRef.current();
      }
    },
    [refreshDriveToken, removeRecord, updateRecord],
  );

  const processQueue = useCallback(() => {
    if (runningIdRef.current || !userIdRef.current) return;
    const next = Object.values(downloadsRef.current)
      .filter((r) => r.status === 'queued')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (next) {
      const p = runDownload(next.driveFileId);
      activeRunPromiseRef.current = p;
    }
  }, [runDownload]);

  processQueueRef.current = processQueue;

  const startDownload = useCallback(
    (movie: Movie, selection: DownloadSelection) => {
      const id = movie.drive_file_id;
      void (async () => {
        if (runningIdRef.current === id) {
          controlActionRef.current.set(id, 'cancel');
          try {
            await activeResumableRef.current?.cancelAsync();
          } catch {
            // Ignore cancellation errors.
          }
          if (activeRunPromiseRef.current) {
            await activeRunPromiseRef.current.catch(() => {});
          }
        }

        const existing = downloadsRef.current[id];
        const ext = getVideoExtension(movie);
        const videoUri = existing?.videoUri || `${getDownloadDir(id)}video.${ext}`;
        const totalBytes = estimateDownloadSize(movie, selection);

        const keptAudioIds = new Set(selection.audioTrackIds);
        const keptSubIds = new Set(selection.subtitleTrackIds);

        const audioTracks: Record<string, DownloadedAudioFile> = {};
        const filesToDelete: string[] = [];
        for (const [trackId, track] of Object.entries(existing?.audioTracks ?? {})) {
          if (keptAudioIds.has(trackId)) {
            audioTracks[trackId] = track;
          } else if (track?.localUri) {
            filesToDelete.push(track.localUri);
          }
        }

        const subtitles: Record<string, DownloadedSubtitleFile> = {};
        for (const [subId, sub] of Object.entries(existing?.subtitles ?? {})) {
          if (keptSubIds.has(subId)) {
            subtitles[subId] = sub;
          } else if (sub?.localUri) {
            filesToDelete.push(sub.localUri);
          }
        }

        if (filesToDelete.length > 0) {
          await Promise.allSettled(
            filesToDelete.map((uri) => FileSystem.deleteAsync(uri, { idempotent: true })),
          );
        }

        const videoDownloaded = Boolean(existing?.videoDownloaded);
        let bytesWritten = 0;
        if (videoDownloaded) {
          let videoSize = Math.max(0, movie.size || 0);
          try {
            const info = await FileSystem.getInfoAsync(videoUri);
            if (info.exists && !info.isDirectory && typeof info.size === 'number' && info.size > 0) {
              videoSize = info.size;
            }
          } catch {
            // Fall back to estimated video size.
          }
          const keptAudioBytes = Object.values(audioTracks).reduce(
            (sum, t) => sum + Math.max(0, t.size || 0),
            0,
          );
          bytesWritten = videoSize + keptAudioBytes;
        }

        const record: DownloadRecord = {
          driveFileId: id,
          movie,
          status: 'queued',
          videoUri,
          videoDownloaded,
          posterUri: existing?.posterUri ?? null,
          audioTracks,
          subtitles,
          selectedAudioIds: selection.audioTrackIds,
          selectedSubtitleIds: selection.subtitleTrackIds,
          bytesWritten,
          totalBytes: Math.max(totalBytes, bytesWritten),
          resumeData: videoDownloaded ? undefined : existing?.resumeData,
          error: undefined,
          createdAt: existing?.createdAt ?? new Date().toISOString(),
        };

        controlActionRef.current.delete(id);
        const next = { ...downloadsRef.current, [id]: record };
        commitState(next, true);
        processQueue();
      })();
    },
    [commitState, processQueue],
  );

  const pauseDownload = useCallback(
    async (driveFileId: string) => {
      const existing = downloadsRef.current[driveFileId];
      if (!existing) return;

      if (runningIdRef.current === driveFileId) {
        controlActionRef.current.set(driveFileId, 'pause');
        const resumable = activeResumableRef.current;
        const isVideoPhase = activePhaseRef.current === 'video';
        if (resumable) {
          try {
            const state = await resumable.pauseAsync();
            if (controlActionRef.current.get(driveFileId) === 'pause') {
              updateRecord(driveFileId, (prev) => ({
                ...prev,
                status: 'paused',
                resumeData: isVideoPhase ? (state.resumeData ?? prev.resumeData) : prev.resumeData,
                error: undefined,
              }));
            }
          } catch {
            if (controlActionRef.current.get(driveFileId) === 'pause') {
              updateRecord(driveFileId, (prev) => ({
                ...prev,
                status: 'paused',
                error: undefined,
              }));
            }
          }
        }
        return;
      }

      if (existing.status === 'queued') {
        updateRecord(driveFileId, (prev) => ({
          ...prev,
          status: 'paused',
          error: undefined,
        }));
      }
    },
    [updateRecord],
  );

  const resumeDownload = useCallback(
    (driveFileId: string) => {
      const existing = downloadsRef.current[driveFileId];
      if (!existing || existing.status === 'completed' || existing.status === 'downloading') return;
      controlActionRef.current.delete(driveFileId);
      updateRecord(driveFileId, (prev) => ({
        ...prev,
        status: 'queued',
        error: undefined,
      }));
      processQueue();
    },
    [updateRecord, processQueue],
  );

  const cancelDownload = useCallback(
    async (driveFileId: string) => {
      if (runningIdRef.current === driveFileId) {
        controlActionRef.current.set(driveFileId, 'cancel');
        try {
          await activeResumableRef.current?.cancelAsync();
        } catch {
          // Ignore cancellation errors.
        }
        return;
      }
      removeRecord(driveFileId);
      await deleteDownloadFiles(driveFileId);
    },
    [removeRecord],
  );

  const removeDownload = useCallback(
    async (driveFileId: string) => {
      await cancelDownload(driveFileId);
    },
    [cancelDownload],
  );

  const removeDownloads = useCallback(
    async (driveFileIds: string[]) => {
      const ids = [...new Set(driveFileIds.filter(Boolean))];
      if (!ids.length) return;

      const activeId = runningIdRef.current;
      const remaining: string[] = [];
      for (const id of ids) {
        if (activeId === id) {
          controlActionRef.current.set(id, 'cancel');
          try {
            await activeResumableRef.current?.cancelAsync();
          } catch {
            // Ignore cancellation errors.
          }
        } else {
          remaining.push(id);
        }
      }

      if (!remaining.length) return;

      const prevMap = downloadsRef.current;
      const toDelete: string[] = [];
      let changed = false;
      const next = { ...prevMap };
      for (const id of remaining) {
        if (next[id]) {
          delete next[id];
          changed = true;
        }
        toDelete.push(id);
      }

      if (changed) {
        commitState(next, true);
      }
      await Promise.allSettled(toDelete.map((id) => deleteDownloadFiles(id)));
    },
    [commitState],
  );

  const removeAllDownloads = useCallback(async () => {
    const activeId = runningIdRef.current;
    const activeRun = activeRunPromiseRef.current;
    if (activeId) {
      controlActionRef.current.set(activeId, 'cancel');
      try {
        await activeResumableRef.current?.cancelAsync();
      } catch {
        // Ignore cancellation errors.
      }
    }
    if (activeRun) {
      await activeRun.catch(() => {});
    }
    commitState({}, true);
    await clearAllDownloadsOnDisk();
  }, [commitState]);

  const openDownloadModal = useCallback((movie: Movie) => {
    const existing = downloadsRef.current[movie.drive_file_id];
    setModalState({
      movie,
      initialSelection: existing
        ? {
            audioTrackIds: [...existing.selectedAudioIds],
            subtitleTrackIds: [...existing.selectedSubtitleIds],
          }
        : undefined,
    });
  }, []);

  const handleConfirmModal = useCallback(
    (movie: Movie, selection: DownloadSelection) => {
      setModalState(null);
      startDownload(movie, selection);
    },
    [startDownload],
  );

  const getDownload = useCallback(
    (driveFileId: string) => downloads[driveFileId],
    [downloads],
  );

  const getCompletedDownload = useCallback(
    (driveFileId: string) => {
      const rec = downloads[driveFileId];
      return rec && rec.status === 'completed' ? rec : undefined;
    },
    [downloads],
  );

  const downloadsList = useMemo(() => {
    return Object.values(downloads).sort((a, b) => {
      const orderDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (orderDiff !== 0) return orderDiff;
      const aTime = a.completedAt ?? a.createdAt;
      const bTime = b.completedAt ?? b.createdAt;
      return bTime.localeCompare(aTime);
    });
  }, [downloads]);

  const completedDownloads = useMemo(
    () => downloadsList.filter((d) => d.status === 'completed'),
    [downloadsList],
  );

  const activeCount = useMemo(
    () => downloadsList.filter((d) => d.status === 'downloading' || d.status === 'queued').length,
    [downloadsList],
  );

  const totalBytesUsed = useMemo(
    () => completedDownloads.reduce((sum, d) => sum + (d.totalBytes || 0), 0),
    [completedDownloads],
  );

  const value = useMemo<DownloadsContextValue>(
    () => ({
      downloads,
      downloadsList,
      completedDownloads,
      activeCount,
      totalBytesUsed,
      loaded,
      getDownload,
      getCompletedDownload,
      openDownloadModal,
      startDownload,
      pauseDownload,
      resumeDownload,
      cancelDownload,
      removeDownload,
      removeDownloads,
      removeAllDownloads,
    }),
    [
      downloads,
      downloadsList,
      completedDownloads,
      activeCount,
      totalBytesUsed,
      loaded,
      getDownload,
      getCompletedDownload,
      openDownloadModal,
      startDownload,
      pauseDownload,
      resumeDownload,
      cancelDownload,
      removeDownload,
      removeDownloads,
      removeAllDownloads,
    ],
  );

  return (
    <DownloadsContext.Provider value={value}>
      {children}
      <DownloadOptionsModal
        movie={modalState?.movie ?? null}
        initialSelection={modalState?.initialSelection}
        onConfirm={handleConfirmModal}
        onClose={() => setModalState(null)}
      />
    </DownloadsContext.Provider>
  );
}

export function useDownloads(): DownloadsContextValue {
  const ctx = useContext(DownloadsContext);
  if (!ctx) throw new Error('useDownloads must be used within DownloadsProvider');
  return ctx;
}
