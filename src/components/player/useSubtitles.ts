import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { driveUrl, type Movie } from '../../api.ts';
import { resolveSubtitles, srtToVtt } from '../../playback.ts';
import type { WebkitVideoElement } from './types.ts';

interface UseSubtitlesOptions {
  movie: Movie;
  autoSubtitles: boolean;
  videoRef: RefObject<WebkitVideoElement | null>;
}

export function useSubtitles({ movie, autoSubtitles, videoRef }: UseSubtitlesOptions) {
  const availableSubtitles = useMemo(() => resolveSubtitles(movie), [movie]);
  const lastSubIdRef = useRef<string | null>(null);

  const [subtitleUrl, setSubtitleUrl] = useState('');
  const [selectedSubId, setSelectedSubId] = useState<string | null>(() =>
    autoSubtitles && availableSubtitles[0] ? availableSubtitles[0].id : null,
  );

  const activeSub = useMemo(
    () => availableSubtitles.find((s) => s.id === selectedSubId) ?? null,
    [availableSubtitles, selectedSubId],
  );

  useEffect(() => {
    const initialSub = autoSubtitles && availableSubtitles[0] ? availableSubtitles[0].id : null;
    lastSubIdRef.current = availableSubtitles[0]?.id ?? null;
    setSubtitleUrl('');
    setSelectedSubId(initialSub);
  }, [movie.drive_file_id, availableSubtitles, autoSubtitles]);

  // Fetch only the currently selected subtitle track.
  useEffect(() => {
    if (!selectedSubId) {
      setSubtitleUrl('');
      return;
    }
    let url = '';
    let cancelled = false;
    setSubtitleUrl('');
    fetch(driveUrl(selectedSubId, 'text/plain'))
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((text) => {
        if (cancelled) return;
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
    if (id) lastSubIdRef.current = id;
    setSelectedSubId(id);
  }, []);

  return {
    availableSubtitles,
    selectedSubId,
    subtitleUrl,
    activeSub,
    toggleCc,
    selectSubtitle,
  };
}
