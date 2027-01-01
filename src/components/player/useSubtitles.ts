import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  autoFetchOnlineSubtitle,
  deleteCachedSubtitle,
  downloadOnlineSubtitle,
  driveUrl,
  extractCachedSubtitleId,
  fetchCachedSubtitles,
  fetchCachedSubtitleText,
  isOnlineSubtitleId,
  saveCachedSubtitleLocally,
  searchOnlineSubtitles,
  type Movie,
  type OnlineSubtitleCandidate,
  type SubtitleTrack,
} from '../../api.ts';
import { resolveSubtitles, srtToVtt } from '../../playback.ts';
import type { WebkitVideoElement } from './types.ts';

interface UseSubtitlesOptions {
  movie: Movie;
  autoSubtitles: boolean;
  videoRef: RefObject<WebkitVideoElement | null>;
}

export function useSubtitles({ movie, autoSubtitles, videoRef }: UseSubtitlesOptions) {
  const driveSubs = useMemo(() => resolveSubtitles(movie), [movie]);
  const [cachedOnlineSubs, setCachedOnlineSubs] = useState<SubtitleTrack[]>([]);

  const availableSubtitles = useMemo(() => {
    const seen = new Set(driveSubs.map((s) => s.id));
    const merged = [...driveSubs];
    for (const sub of cachedOnlineSubs) {
      if (!seen.has(sub.id)) {
        seen.add(sub.id);
        merged.push(sub);
      }
    }
    return merged;
  }, [driveSubs, cachedOnlineSubs]);

  const driveSubsRef = useRef(driveSubs);
  driveSubsRef.current = driveSubs;
  const autoSubtitlesRef = useRef(autoSubtitles);
  autoSubtitlesRef.current = autoSubtitles;
  const activeMovieIdRef = useRef(movie.drive_file_id);
  activeMovieIdRef.current = movie.drive_file_id;
  const lastSubIdRef = useRef<string | null>(null);
  const onlineContentRef = useRef<Map<string, string>>(new Map());
  const userSelectedRef = useRef(false);
  const autoTriedMovieRef = useRef<string | null>(null);

  const [subtitleUrl, setSubtitleUrl] = useState('');
  const [selectedSubId, setSelectedSubId] = useState<string | null>(() =>
    autoSubtitles && driveSubs[0] ? driveSubs[0].id : null,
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

  const activeSub = useMemo(
    () => availableSubtitles.find((s) => s.id === selectedSubId) ?? null,
    [availableSubtitles, selectedSubId],
  );

  // Reset per-movie subtitle state when switching videos.
  useEffect(() => {
    const initialSub = autoSubtitlesRef.current && driveSubsRef.current[0]
      ? driveSubsRef.current[0].id
      : null;
    lastSubIdRef.current = initialSub;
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
    setSubtitleUrl('');
    setSelectedSubId(initialSub);
  }, [movie.drive_file_id]);

  // Load cached online subtitles and auto-fetch English when no subtitles exist.
  useEffect(() => {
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
          lastSubIdRef.current = cached[0].id;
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
            lastSubIdRef.current = result.track.id;
            if (!userSelectedRef.current) {
              setSelectedSubId(result.track.id);
            }
          }
        } catch {
          // Non-fatal: users can still search manually in CC menu.
        } finally {
          if (!cancelled) setAutoFetching(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [movie.drive_file_id]);

  // Fetch only the currently selected subtitle track.
  useEffect(() => {
    if (!selectedSubId) {
      setSubtitleUrl('');
      return;
    }
    let url = '';
    let cancelled = false;
    setSubtitleUrl('');

    const loadText = async (): Promise<string | null> => {
      if (isOnlineSubtitleId(selectedSubId)) {
        const cachedText = onlineContentRef.current.get(selectedSubId);
        if (cachedText) return cachedText;
        const cacheId = extractCachedSubtitleId(selectedSubId);
        if (!cacheId) return null;
        const text = await fetchCachedSubtitleText(cacheId);
        if (text) onlineContentRef.current.set(selectedSubId, text);
        return text;
      }
      const res = await fetch(driveUrl(selectedSubId, 'text/plain'));
      if (!res.ok) throw new Error(`Subtitle fetch failed (${res.status})`);
      return res.text();
    };

    loadText()
      .then((text) => {
        if (cancelled || !text) return;
        url = URL.createObjectURL(new Blob([srtToVtt(text)], { type: 'text/vtt' }));
        setSubtitleUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSubtitleUrl('');
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [selectedSubId]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks || v.textTracks.length === 0) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = selectedSubId && subtitleUrl ? 'showing' : 'hidden';
    }
  }, [selectedSubId, subtitleUrl, videoRef]);

  const toggleCc = useCallback(() => {
    if (!availableSubtitles.length) return;
    userSelectedRef.current = true;
    setSelectedSubId((prev) => {
      if (prev) {
        lastSubIdRef.current = prev;
        return null;
      }
      const fallback = lastSubIdRef.current;
      if (fallback && availableSubtitles.some((s) => s.id === fallback)) return fallback;
      return availableSubtitles[0].id;
    });
  }, [availableSubtitles]);

  const selectSubtitle = useCallback((id: string | null) => {
    userSelectedRef.current = true;
    if (id) lastSubIdRef.current = id;
    setSelectedSubId(id);
  }, []);

  const searchOnline = useCallback(
    async (langOverride?: string, query?: string) => {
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
        setOnlineError(e instanceof Error ? e.message : 'Subtitle search failed.');
      } finally {
        if (activeMovieIdRef.current === movieId) setSearching(false);
      }
    },
    [movie.drive_file_id, searchLang],
  );

  const downloadOnline = useCallback(
    async (candidate: OnlineSubtitleCandidate): Promise<boolean> => {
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
        lastSubIdRef.current = track.id;
        userSelectedRef.current = true;
        setSelectedSubId(track.id);
        return true;
      } catch (e) {
        if (activeMovieIdRef.current !== movieId) return false;
        setOnlineError(e instanceof Error ? e.message : 'Could not download subtitle.');
        return false;
      } finally {
        if (activeMovieIdRef.current === movieId) setDownloadingSubId(null);
      }
    },
    [movie.drive_file_id],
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
        if (lastSubIdRef.current === track.id) lastSubIdRef.current = null;
      } catch (e) {
        if (activeMovieIdRef.current !== movieId) return;
        setOnlineError(e instanceof Error ? e.message : 'Could not remove subtitle.');
      }
    },
    [movie.drive_file_id],
  );

  const saveOnlineLocal = useCallback(
    async (track: SubtitleTrack): Promise<string | null> => {
      const movieId = movie.drive_file_id;
      setOnlineError('');
      try {
        return await saveCachedSubtitleLocally(movie, track, onlineContentRef.current.get(track.id));
      } catch (e) {
        if (activeMovieIdRef.current === movieId) {
          setOnlineError(e instanceof Error ? e.message : 'Could not download subtitle.');
        }
        return null;
      }
    },
    [movie],
  );

  return {
    availableSubtitles,
    selectedSubId,
    subtitleUrl,
    activeSub,
    toggleCc,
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
    saveOnlineLocal,
  };
}
