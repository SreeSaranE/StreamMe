import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { AppState } from 'react-native';
import { isFinished } from '@shared/playback';
import type { Progress } from '@shared/types';
import { useLibrary } from '@/context/LibraryContext';

interface UseMobileWatchProgressOptions {
  movieId: string;
  saved?: Progress;
  currentTimeRef: MutableRefObject<number>;
  durationRef: MutableRefObject<number>;
  restoringPositionRef: MutableRefObject<boolean>;
  onResetPosition: () => void;
}

export function useMobileWatchProgress({
  movieId,
  saved,
  currentTimeRef,
  durationRef,
  restoringPositionRef,
  onResetPosition,
}: UseMobileWatchProgressOptions) {
  const { recordProgress, clearProgress } = useLibrary();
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
    (forceCompleted = false) => {
      if (!forceCompleted && (!readyRef.current || restoringPositionRef.current)) return;
      const dur = durationRef.current;
      const cur = currentTimeRef.current;
      if (!Number.isFinite(dur) || dur <= 0) return;
      if (!forceCompleted && cur < 1) return;

      lastSaveRef.current = Date.now();
      const pos = forceCompleted ? dur : cur;
      const row: Progress = {
        drive_file_id: movieId,
        position_seconds: pos,
        duration_seconds: dur,
        completed: forceCompleted ? true : isFinished(pos, dur),
        updated_at: new Date().toISOString(),
      };

      recordProgress(row).then(
        () => {
          if (mountedRef.current) setSaveError('');
        },
        () => {
          lastSaveRef.current = 0;
          if (mountedRef.current) {
            setSaveError(
              forceCompleted
                ? 'Could not mark as watched. Please try again.'
                : 'Could not save watch progress. Will retry automatically.',
            );
          }
        },
      );
    },
    [movieId, currentTimeRef, durationRef, restoringPositionRef, recordProgress],
  );

  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        saveRef.current(false);
      }
    });
    return () => {
      sub.remove();
      saveRef.current(false);
    };
  }, [movieId]);

  const maybePeriodicSave = useCallback(() => {
    if (Date.now() - lastSaveRef.current > 10_000) {
      save(false);
    }
  }, [save]);

  const handleMarkWatched = useCallback(() => {
    if (saved?.completed) {
      void clearProgress(movieId);
      onResetPosition();
    } else {
      save(true);
    }
  }, [saved?.completed, clearProgress, movieId, onResetPosition, save]);

  return {
    saveError,
    markReady,
    save,
    maybePeriodicSave,
    handleMarkWatched,
  };
}
