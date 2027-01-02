import * as FileSystem from 'expo-file-system/legacy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  driveMediaUrl,
  extractCachedSubtitleId,
  isOnlineSubtitleId,
} from '@shared/api-core';
import { parseSubtitleCues, resolveSubtitles, type SubtitleCue } from '@shared/playback';
import type { Movie, OnlineSubtitleCandidate, SubtitleTrack } from '@shared/types';
import { useLibrary } from '@/context/LibraryContext';
import {
  autoFetchOnlineSubtitle,
  deleteCachedSubtitle,
  downloadOnlineSubtitle,
  fetchCachedSubtitles,
  fetchCachedSubtitleText,
  isNetworkError,
  searchOnlineSubtitles,
} from '@/lib/api';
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

  const driveSubs = useMemo(() => resolveSubtitles(movie), [movie]);
  const [cachedOnlineSubs, setCachedOnlineSubs] = useState<SubtitleTrack[]>([]);

  const availableSubtitles = useMemo(() => {
    if (isOffline) {
      const localEntries = Object.values(localSubtitles ?? {});
      const localDriveSubs = driveSubs.filter((s) => Boolean(localSubtitles?.[s.id]?.localUri));
      const knownIds = new Set(localDriveSubs.map((s) => s.id));
      const localOnlineSubs: SubtitleTrack[] = localEntries
        .filter((entry) => entry?.localUri && isOnlineSubtitleId(entry.id) && !knownIds.has(entry.id))
        .map((entry) => ({
          id: entry.id,
          cacheId: extractCachedSubtitleId(entry.id) ?? undefined,
          lang: entry.lang,
          label: entry.label,
          source: 'online' as const,
        }));
      return [...localDriveSubs, ...localOnlineSubs];
    }

    const seen = new Set(driveSubs.map((s) => s.id));
    const merged = [...driveSubs];
    for (const sub of cachedOnlineSubs) {
      if (!seen.has(sub.id)) {
        seen.add(sub.id);
        merged.push(sub);
      }
    }
    return merged;
  }, [driveSubs, cachedOnlineSubs, localSubtitles, isOffline]);

  const driveSubsRef = useRef(driveSubs);
  driveSubsRef.current = driveSubs;
  const autoSubtitlesRef = useRef(autoSubtitles);
  autoSubtitlesRef.current = autoSubtitles;
  const driveTokenRef = useRef(driveToken);
  driveTokenRef.current = driveToken;

  const activeMovieIdRef = useRef(movie.drive_file_id);
  activeMovieIdRef.current = movie.drive_file_id;
  const prevMovieIdRef = useRef(movie.drive_file_id);
  const onlineContentRef = useRef<Map<string, string>>(new Map());
  const userSelectedRef = useRef(false);
  const autoTriedMovieRef = useRef<string | null>(null);

  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(() =>
    autoSubtitles && availableSubtitles[0] ? availableSubtitles[0].id : null,
  );

  // Online subtitle provider state.
  const [searchLang, setSearchLang] = useState<string>('en');
  const [searching, setSearching] = useState(false);
  const [autoFetching, setAutoFetching] = useState(false);
  const [downloadingSubId, setDownloadingSubId] = useState<string | null>(null);
  const [onlineCandidates, setOnlineCandidates] = useState<OnlineSubtitleCandidate[]>([]);
  const [onlineConfigured, setOnlineConfigured] = useState<boolean | null>(null);
  const [onlineSearched, setOnlineSearched] = useState(false);
  const [onlineError, setOnlineError] = useState('');

  // Reset per-movie subtitle state when switching videos.
  useEffect(() => {
    if (prevMovieIdRef.current === movie.drive_file_id) return;
    prevMovieIdRef.current = movie.drive_file_id;
    userSelectedRef.current = false;
    autoTriedMovieRef.current = null;
    onlineContentRef.current.clear();
    setCachedOnlineSubs([]);
    setOnlineCandidates([]);
    setOnlineConfigured(null);
    setOnlineSearched(false);
    setOnlineError('');
    setDownloadingSubId(null);
    setAutoFetching(false);

    const initialSub =
      autoSubtitlesRef.current && driveSubsRef.current[0] ? driveSubsRef.current[0].id : null;
    setCues([]);
    setSelectedSubId(initialSub);
  }, [movie.drive_file_id]);

  // Load cached online subtitles and auto-fetch English when no subtitles exist.
  useEffect(() => {
    if (isOffline) {
      setAutoFetching(false);
      return;
    }

    let cancelled = false;
    const movieId = movie.drive_file_id;

    (async () => {
      let cached: SubtitleTrack[] = [];
      try {
        cached = await fetchCachedSubtitles(movieId);
      } catch {
        cached = [];
      }
      if (cancelled) return;

      if (cached.length > 0) {
        setCachedOnlineSubs(cached);
        if (driveSubsRef.current.length === 0 && autoSubtitlesRef.current && !userSelectedRef.current) {
          setSelectedSubId((prev) => prev ?? cached[0].id);
        }
        return;
      }

      if (
        driveSubsRef.current.length === 0 &&
        autoSubtitlesRef.current &&
        autoTriedMovieRef.current !== movieId
      ) {
        autoTriedMovieRef.current = movieId;
        setAutoFetching(true);
        try {
          const result = await autoFetchOnlineSubtitle(movieId, 'en');
          if (cancelled) return;
          if (typeof result.configured === 'boolean') {
            setOnlineConfigured(result.configured);
          }
          if (result.track) {
            if (result.content) {
              onlineContentRef.current.set(result.track.id, result.content);
            }
            setCachedOnlineSubs([result.track]);
            if (!userSelectedRef.current) {
              setSelectedSubId(result.track.id);
            }
          }
        } catch {
          // Auto-fetch errors are non-fatal; users can still search manually in CC menu.
        } finally {
          if (!cancelled) setAutoFetching(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [movie.drive_file_id, isOffline]);

  useEffect(() => {
    setSelectedSubId((prev) =>
      prev && !availableSubtitles.some((s) => s.id === prev) ? null : prev,
    );
  }, [availableSubtitles]);

  const localSubUri = selectedSubId ? localSubtitles?.[selectedSubId]?.localUri : undefined;

  // Load cue text for the active subtitle track.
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

    if (isOnlineSubtitleId(selectedSubId)) {
      const cachedText = onlineContentRef.current.get(selectedSubId);
      if (cachedText) {
        setCues(parseSubtitleCues(cachedText));
        return;
      }

      const cacheId = extractCachedSubtitleId(selectedSubId);
      if (!cacheId) {
        setCues([]);
        return;
      }

      fetchCachedSubtitleText(cacheId)
        .then((text) => {
          if (cancelled) return;
          if (text) {
            onlineContentRef.current.set(selectedSubId, text);
            setCues(parseSubtitleCues(text));
          } else {
            setCues([]);
          }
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
    userSelectedRef.current = true;
    setSelectedSubId(id);
  }, []);

  const searchOnline = useCallback(
    async (langOverride?: string, query?: string) => {
      if (isOffline) return;
      const movieId = movie.drive_file_id;
      const targetLang = langOverride ?? searchLang;
      if (langOverride) setSearchLang(langOverride);
      setSearching(true);
      setOnlineError('');
      setOnlineSearched(true);
      try {
        const res = await searchOnlineSubtitles(movieId, {
          lang: targetLang,
          query,
        });
        if (activeMovieIdRef.current !== movieId) return;
        setOnlineConfigured(res.configured);
        setOnlineCandidates(res.candidates);
      } catch (e) {
        if (activeMovieIdRef.current !== movieId) return;
        setOnlineCandidates([]);
        setOnlineError(
          isNetworkError(e)
            ? "You're offline. Connect to the internet to search subtitles."
            : e instanceof Error
              ? e.message
              : 'Subtitle search failed.',
        );
      } finally {
        if (activeMovieIdRef.current === movieId) setSearching(false);
      }
    },
    [isOffline, movie.drive_file_id, searchLang],
  );

  const downloadOnline = useCallback(
    async (candidate: OnlineSubtitleCandidate): Promise<boolean> => {
      if (isOffline) return false;
      const movieId = movie.drive_file_id;
      const key = `${candidate.provider}:${candidate.providerSubId}`;
      setDownloadingSubId(key);
      setOnlineError('');
      try {
        const res = await downloadOnlineSubtitle(movieId, candidate);
        if (activeMovieIdRef.current !== movieId) return false;
        if (!res.track) {
          setOnlineError('Could not download this subtitle.');
          return false;
        }
        if (res.content) {
          onlineContentRef.current.set(res.track.id, res.content);
        }
        const track = res.track;
        setCachedOnlineSubs((prev) => {
          const rest = prev.filter((item) => item.id !== track.id);
          return [track, ...rest];
        });
        userSelectedRef.current = true;
        setSelectedSubId(track.id);
        return true;
      } catch (e) {
        if (activeMovieIdRef.current !== movieId) return false;
        setOnlineError(
          isNetworkError(e)
            ? "You're offline. Connect to the internet to download subtitles."
            : e instanceof Error
              ? e.message
              : 'Could not download subtitle.',
        );
        return false;
      } finally {
        if (activeMovieIdRef.current === movieId) setDownloadingSubId(null);
      }
    },
    [isOffline, movie.drive_file_id],
  );

  const deleteOnline = useCallback(
    async (track: SubtitleTrack): Promise<void> => {
      const movieId = movie.drive_file_id;
      const cacheId = track.cacheId ?? extractCachedSubtitleId(track.id);
      if (!cacheId) return;
      setOnlineError('');
      try {
        await deleteCachedSubtitle(cacheId);
        if (activeMovieIdRef.current !== movieId) return;
        onlineContentRef.current.delete(track.id);
        setCachedOnlineSubs((prev) => prev.filter((item) => item.id !== track.id));
        setSelectedSubId((prev) => (prev === track.id ? null : prev));
      } catch (e) {
        if (activeMovieIdRef.current !== movieId) return;
        setOnlineError(
          isNetworkError(e)
            ? "You're offline. Connect to the internet to remove subtitles."
            : e instanceof Error
              ? e.message
              : 'Could not remove subtitle.',
        );
      }
    },
    [movie.drive_file_id],
  );

  return {
    availableSubtitles,
    selectedSubId,
    cues,
    selectSubtitle,
    searchLang,
    setSearchLang,
    searching,
    autoFetching,
    downloadingSubId,
    onlineCandidates,
    onlineConfigured,
    onlineSearched,
    onlineError,
    searchOnline,
    downloadOnline,
    deleteOnline,
  };
}
