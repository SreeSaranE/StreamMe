import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { saveProgress, type Progress } from '../../api.ts';
import { isFinished } from '../../playback.ts';
import type { WebkitVideoElement } from './types.ts';

interface UseWatchProgressOptions {
  movieId: string;
  saved?: Progress;
  videoRef: RefObject<WebkitVideoElement | null>;
  onProgress: (p: Progress) => void;
  onClearProgress: (driveFileId: string) => void;
  onResetTime: () => void;
}

export function useWatchProgress({
  movieId,
  saved,
  videoRef,
  onProgress,
  onClearProgress,
  onResetTime,
}: UseWatchProgressOptions) {
  // Stays false until metadata/resume seek completes so 0:00 never overwrites saved progress.
  const readyRef = useRef(false);
  const lastSaveRef = useRef(0);
  const mountedRef = useRef(true);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    readyRef.current = false;
    lastSaveRef.current = 0;
    setSaveError('');
  }, [movieId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const markReady = useCallback(() => {
    readyRef.current = true;
  }, []);

  const save = useCallback(
    (forceCompleted = false, keepalive = false) => {
      const v = videoRef.current;
      if (!v || !readyRef.current || !Number.isFinite(v.duration) || v.duration <= 0) return;
      if (!forceCompleted && v.currentTime < 1) return;
      lastSaveRef.current = Date.now();
      const pos = forceCompleted ? v.duration : v.currentTime;
      const row: Progress = {
        drive_file_id: movieId,
        position_seconds: pos,
        duration_seconds: v.duration,
        completed: forceCompleted ? true : isFinished(pos, v.duration),
        updated_at: new Date().toISOString(),
      };
      onProgress(row);
      saveProgress(row, { keepalive }).then(
        () => {
          if (mountedRef.current) setSaveError('');
        },
        (err) => {
          console.error('Failed to save watch progress:', err);
          lastSaveRef.current = 0;
          if (mountedRef.current && !keepalive) {
            setSaveError(
              forceCompleted
                ? 'Could not mark as watched. Please try again.'
                : 'Could not save watch progress. Will retry automatically.',
            );
          }
        },
      );
    },
    [movieId, onProgress, videoRef],
  );

  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') saveRef.current(false, true);
    };
    const onPageHide = () => {
      saveRef.current(false, true);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [movieId]);

  const maybePeriodicSave = useCallback(() => {
    if (Date.now() - lastSaveRef.current > 10_000) save();
  }, [save]);

  const handleMarkWatched = useCallback(() => {
    if (saved?.completed) {
      onClearProgress(movieId);
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
        onResetTime();
      }
    } else {
      save(true);
    }
  }, [movieId, onClearProgress, onResetTime, save, saved?.completed, videoRef]);

  return {
    saveError,
    markReady,
    save,
    maybePeriodicSave,
    handleMarkWatched,
  };
}
