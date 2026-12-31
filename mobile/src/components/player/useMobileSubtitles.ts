import * as FileSystem from 'expo-file-system/legacy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { driveMediaUrl } from '@shared/api-core';
import { parseSubtitleCues, resolveSubtitles, type SubtitleCue } from '@shared/playback';
import type { Movie } from '@shared/types';
import { useLibrary } from '@/context/LibraryContext';
import type { DownloadedSubtitleFile } from '@/lib/downloads';

interface UseMobileSubtitlesOptions {
  movie: Movie;
  autoSubtitles: boolean;
  localSubtitles?: Record<string, DownloadedSubtitleFile>;
  isOffline?: boolean;
}

export function useMobileSubtitles({
  movie,
  autoSubtitles,
  localSubtitles,
  isOffline = false,
}: UseMobileSubtitlesOptions) {
  const { driveToken, refreshDriveToken } = useLibrary();
  const availableSubtitles = useMemo(() => {
    const subs = resolveSubtitles(movie);
    if (isOffline) {
      return subs.filter((s) => Boolean(localSubtitles?.[s.id]?.localUri));
    }
    return subs;
  }, [movie, localSubtitles, isOffline]);
  const availableSubtitlesRef = useRef(availableSubtitles);
  availableSubtitlesRef.current = availableSubtitles;
  const autoSubtitlesRef = useRef(autoSubtitles);
  autoSubtitlesRef.current = autoSubtitles;
  const prevMovieIdRef = useRef(movie.drive_file_id);
  const driveTokenRef = useRef(driveToken);
  driveTokenRef.current = driveToken;

  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(() =>
    autoSubtitles && availableSubtitles[0] ? availableSubtitles[0].id : null,
  );

  const activeSub = useMemo(
    () => availableSubtitles.find((s) => s.id === selectedSubId) ?? null,
    [availableSubtitles, selectedSubId],
  );

  useEffect(() => {
    if (prevMovieIdRef.current === movie.drive_file_id) return;
    prevMovieIdRef.current = movie.drive_file_id;
    const subs = availableSubtitlesRef.current;
    const initialSub = autoSubtitlesRef.current && subs[0] ? subs[0].id : null;
    setCues([]);
    setSelectedSubId(initialSub);
  }, [movie.drive_file_id]);

  useEffect(() => {
    setSelectedSubId((prev) =>
      prev && !availableSubtitles.some((s) => s.id === prev) ? null : prev,
    );
  }, [availableSubtitles]);

  const localSubUri = selectedSubId ? localSubtitles?.[selectedSubId]?.localUri : undefined;

  useEffect(() => {
    if (!selectedSubId) {
      setCues([]);
      return;
    }

    let cancelled = false;
    setCues([]);

    if (localSubUri) {
      FileSystem.readAsStringAsync(localSubUri)
        .then((text) => {
          if (!cancelled) setCues(parseSubtitleCues(text));
        })
        .catch(() => {
          if (!cancelled) setCues([]);
        });
      return () => {
        cancelled = true;
      };
    }

    const fetchWithAuth = async (force = false, failedToken?: string): Promise<string> => {
      const tokenObj = force
        ? await refreshDriveToken(true, failedToken)
        : (driveTokenRef.current ?? (await refreshDriveToken(false)));
      const res = await fetch(driveMediaUrl(selectedSubId), {
        headers: { Authorization: `Bearer ${tokenObj.value}` },
      });
      if (res.status === 401 && !force) {
        return fetchWithAuth(true, tokenObj.value);
      }
      if (!res.ok) {
        throw new Error(`Subtitle fetch failed (${res.status})`);
      }
      return res.text();
    };

    fetchWithAuth()
      .then((text) => {
        if (!cancelled) setCues(parseSubtitleCues(text));
      })
      .catch(() => {
        if (!cancelled) setCues([]);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSubId, localSubUri, refreshDriveToken]);

  const selectSubtitle = useCallback((id: string | null) => {
    setSelectedSubId(id);
  }, []);

  return {
    availableSubtitles,
    selectedSubId,
    cues,
    activeSub,
    selectSubtitle,
  };
}
