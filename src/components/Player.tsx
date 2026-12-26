import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { driveUrl, posterSrc, supabase, type Movie, type Progress } from '../api.ts';
import { formatDuration, formatTime, isFinished, resumeAt, srtToVtt } from '../playback.ts';
import type { PlaybackSpeed, Preferences } from '../preferences.ts';
import { Icon } from './Icons.tsx';

interface WebkitVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
}

interface PlayerProps {
  movie: Movie;
  movies: Movie[];
  saved?: Progress;
  isFavorite: boolean;
  prefs: Preferences;
  onProgress: (p: Progress) => void;
  onClearProgress: (driveFileId: string) => void;
  onFavorite: (m: Movie) => void;
  onSelectMovie: (m: Movie) => void;
  onClose: () => void;
}

const SPEEDS: PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];

export default function Player({
  movie,
  movies,
  saved,
  isFavorite,
  prefs,
  onProgress,
  onClearProgress,
  onFavorite,
  onSelectMovie,
  onClose,
}: PlayerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<WebkitVideoElement>(null);
  // Stays false until metadata/resume seek completes so 0:00 never overwrites saved progress.
  const readyRef = useRef(false);
  const lastSaveRef = useRef(0);
  const hideTimerRef = useRef<number | undefined>(undefined);

  const [subtitles, setSubtitles] = useState('');
  const [ccOn, setCcOn] = useState(Boolean(movie.subtitle_file_id && prefs.autoSubtitles));
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(movie.duration_seconds ?? 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(prefs.defaultSpeed);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoverTip, setHoverTip] = useState<{ pct: number; time: number } | null>(null);
  const [error, setError] = useState('');

  const upNext = useMemo(() => {
    const others = movies.filter((m) => m.drive_file_id !== movie.drive_file_id);
    const sameFolder = others.filter((m) => movie.folder && m.folder === movie.folder);
    const rest = others.filter((m) => !movie.folder || m.folder !== movie.folder);
    return [...sameFolder, ...rest].slice(0, 6);
  }, [movies, movie]);

  useEffect(() => {
    readyRef.current = false;
    lastSaveRef.current = 0;
    setError('');
    setSubtitles('');
    setCcOn(Boolean(movie.subtitle_file_id && prefs.autoSubtitles));
    setCurrentTime(0);
    setDuration(movie.duration_seconds ?? 0);
    setBufferedEnd(0);
    setBuffering(true);
    setSpeed(prefs.defaultSpeed);
    setSpeedMenuOpen(false);
    setControlsVisible(true);
  }, [movie.drive_file_id, movie.duration_seconds, movie.subtitle_file_id, prefs.autoSubtitles, prefs.defaultSpeed]);

  const save = useCallback(
    (forceCompleted?: boolean) => {
      const v = videoRef.current;
      if (!v || !readyRef.current || !Number.isFinite(v.duration) || v.duration <= 0) return;
      if (!forceCompleted && v.currentTime < 1) return;
      lastSaveRef.current = Date.now();
      const pos = forceCompleted ? v.duration : v.currentTime;
      const row: Progress = {
        drive_file_id: movie.drive_file_id,
        position_seconds: pos,
        duration_seconds: v.duration,
        completed: forceCompleted ? true : isFinished(pos, v.duration),
        updated_at: new Date().toISOString(),
      };
      onProgress(row);
      supabase
        .from('watch_progress')
        .upsert(row, { onConflict: 'user_id,drive_file_id' })
        .then(() => {});
    },
    [movie.drive_file_id, onProgress],
  );

  const saveRef = useRef(save);
  saveRef.current = save;

  const scheduleHide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    const v = videoRef.current;
    if (v && !v.paused && !speedMenuOpen) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 2400);
    }
  }, [speedMenuOpen]);

  useEffect(() => {
    scheduleHide();
    return () => window.clearTimeout(hideTimerRef.current);
  }, [playing, speedMenuOpen, scheduleHide]);

  useEffect(() => {
    const flush = () => saveRef.current();
    const element = videoRef.current;
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
      element?.pause();
    };
  }, [movie.drive_file_id]);

  useEffect(() => {
    if (!movie.subtitle_file_id) return;
    let url = '';
    let cancelled = false;
    fetch(driveUrl(movie.subtitle_file_id, 'text/plain'))
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((text) => {
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([srtToVtt(text)], { type: 'text/vtt' }));
        setSubtitles(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [movie.subtitle_file_id]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks || v.textTracks.length === 0) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = ccOn ? 'showing' : 'hidden';
    }
  }, [ccOn, subtitles]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
    scheduleHide();
  }, [scheduleHide]);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration)) return;
      v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
      setCurrentTime(v.currentTime);
      scheduleHide();
    },
    [scheduleHide],
  );

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const nextMuted = !v.muted;
    v.muted = nextMuted;
    setMuted(nextMuted);
    if (!nextMuted && v.volume === 0) {
      v.volume = 0.8;
      setVolume(0.8);
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current;
    const v = videoRef.current;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else if (stage?.requestFullscreen) {
      stage.requestFullscreen().catch(() => {
        v?.webkitEnterFullscreen?.();
      });
    } else {
      v?.webkitEnterFullscreen?.();
    }
  }, []);

  const handleClose = useCallback(() => {
    save();
    onClose();
  }, [save, onClose]);

  const handleSelectNext = useCallback(
    (nextMovie: Movie) => {
      save();
      onSelectMovie(nextMovie);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [save, onSelectMovie],
  );

  const toggleCc = useCallback(() => {
    if (!movie.subtitle_file_id) return;
    setCcOn((prev) => !prev);
  }, [movie.subtitle_file_id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.matches('input, textarea, select') || target.isContentEditable)) {
        if (target.tagName !== 'INPUT' || (target as HTMLInputElement).type !== 'range') return;
      }
      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        handleClose();
      } else if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-prefs.skipSeconds);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(prefs.skipSeconds);
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 'c') {
        toggleCc();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, togglePlay, seekBy, prefs.skipSeconds, toggleMute, toggleCc, toggleFullscreen]);

  useEffect(() => {
    if (!speedMenuOpen) return;
    const onClick = () => setSpeedMenuOpen(false);
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, [speedMenuOpen]);

  function handleSpeedChange(next: PlaybackSpeed) {
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
    setSpeedMenuOpen(false);
  }

  function handleVolumeChange(val: number) {
    const v = videoRef.current;
    setVolume(val);
    setMuted(val === 0);
    if (v) {
      v.volume = val;
      v.muted = val === 0;
    }
  }

  function handleScrubHover(e: MouseEvent<HTMLDivElement>) {
    if (!duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverTip({ pct: ratio * 100, time: ratio * duration });
  }

  function handleMarkWatched() {
    if (saved?.completed) {
      onClearProgress(movie.drive_file_id);
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
        setCurrentTime(0);
      }
    } else {
      save(true);
    }
  }

  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const metaLine = [movie.year, formatDuration(duration)].filter(Boolean).join(' · ');
  const stageClass = [
    'video-stage',
    !playing ? 'is-paused' : '',
    !controlsVisible && playing && !speedMenuOpen ? 'controls-hidden' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="player-wrap">
      <div
        ref={stageRef}
        className={stageClass}
        onPointerMove={scheduleHide}
        onPointerLeave={() => {
          if (playing && !speedMenuOpen) setControlsVisible(false);
        }}
      >
        <div className="stage-top">
          <button
            className="p-btn"
            type="button"
            onClick={handleClose}
            aria-label="Back to library"
          >
            <Icon name="back" size={18} />
          </button>
          <span className="stage-title">{movie.title}</span>
        </div>

        <video
          key={movie.drive_file_id}
          ref={videoRef}
          className={`video-el sub-${prefs.subtitleSize}`}
          src={driveUrl(movie.drive_file_id, movie.mime_type, movie.size)}
          autoPlay
          playsInline
          preload="metadata"
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            v.playbackRate = prefs.defaultSpeed;
            v.volume = volume;
            v.muted = muted;
            setDuration(Number.isFinite(v.duration) ? v.duration : movie.duration_seconds ?? 0);
            if (prefs.resumeMode === 'auto') {
              const at = resumeAt(saved?.position_seconds, v.duration);
              if (at) v.currentTime = at;
            }
            setCurrentTime(v.currentTime);
            readyRef.current = true;
            setBuffering(false);
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false);
            save();
          }}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => setBuffering(false)}
          onCanPlay={() => setBuffering(false)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setCurrentTime(v.currentTime);
            if (Date.now() - lastSaveRef.current > 10_000) save();
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onSeeked={() => save()}
          onEnded={() => {
            save(true);
            if (prefs.autoPlayNext && upNext[0]) {
              onSelectMovie(upNext[0]);
            }
          }}
          onError={() => {
            setBuffering(false);
            setError('Cannot play this file. Check codec compatibility (MP4 H.264 + AAC) or Drive access.');
          }}
        >
          {subtitles && (
            <track
              kind="subtitles"
              label="Subtitles"
              srcLang="en"
              src={subtitles}
              default={prefs.autoSubtitles}
            />
          )}
        </video>

        <div className="center-pulse" aria-hidden="true">
          {buffering ? (
            <div className="center-spinner" />
          ) : (
            <div className="center-pulse-btn">
              <Icon name="play" size={24} />
            </div>
          )}
        </div>

        <div className="stage-controls">
          <div
            className="scrubber"
            onMouseMove={handleScrubHover}
            onMouseLeave={() => setHoverTip(null)}
          >
            <div className="scrub-track">
              <div className="scrub-buf" style={{ width: `${bufferedPct}%` }} />
              <div className="scrub-fill" style={{ width: `${playedPct}%` }} />
            </div>
            <input
              className="scrub-input"
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              aria-label="Seek timeline"
              onChange={(e) => {
                const next = Number(e.target.value);
                setCurrentTime(next);
                if (videoRef.current) videoRef.current.currentTime = next;
                scheduleHide();
              }}
            />
            {hoverTip && (
              <div className="scrub-tip" style={{ left: `${hoverTip.pct}%` }}>
                {formatTime(hoverTip.time)}
              </div>
            )}
          </div>

          <div className="ctrl-row">
            <div className="ctrl-grp">
              <button
                className="p-btn"
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
              >
                <Icon name={playing ? 'pause' : 'play'} size={17} />
              </button>
              <button
                className="p-btn"
                type="button"
                onClick={() => seekBy(-prefs.skipSeconds)}
                aria-label={`Back ${prefs.skipSeconds} seconds`}
              >
                <Icon name="rewind" size={16} />
              </button>
              <button
                className="p-btn"
                type="button"
                onClick={() => seekBy(prefs.skipSeconds)}
                aria-label={`Forward ${prefs.skipSeconds} seconds`}
              >
                <Icon name="forward" size={16} />
              </button>
              <div className="vol-wrap">
                <button
                  className="p-btn"
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                >
                  <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={16} />
                </button>
                <input
                  className="vol-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  aria-label="Volume"
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                />
              </div>
              <span className="time-display">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>

            <div className="ctrl-grp">
              {movie.subtitle_file_id && (
                <button
                  className={ccOn ? 'p-btn on' : 'p-btn'}
                  type="button"
                  aria-pressed={ccOn}
                  aria-label="Toggle subtitles"
                  onClick={toggleCc}
                >
                  <Icon name="cc" size={17} />
                </button>
              )}
              <div className="speed-wrap">
                <button
                  className="p-btn speed-btn"
                  type="button"
                  aria-label="Playback speed"
                  aria-expanded={speedMenuOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSpeedMenuOpen((o) => !o);
                  }}
                >
                  {speed}x
                </button>
                {speedMenuOpen && (
                  <div className="speed-menu" onClick={(e) => e.stopPropagation()}>
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={speed === s ? 'active' : ''}
                        onClick={() => handleSpeedChange(s)}
                      >
                        <span>{s}x</span>
                        {speed === s && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                className="p-btn"
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              >
                <Icon name={isFullscreen ? 'minimize' : 'expand'} size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>

      <section className="player-below">
        {error && (
          <div className="banner-error" role="alert">
            {error}
          </div>
        )}

        <div className="below-head">
          <div className="below-info">
            <h1>{movie.title}</h1>
            {metaLine && <div className="below-meta">{metaLine}</div>}
            {movie.overview && <p className="below-desc">{movie.overview}</p>}
          </div>
          <div className="below-actions">
            <button
              className={isFavorite ? 'btn btn-pri' : 'btn'}
              type="button"
              aria-pressed={isFavorite}
              onClick={() => onFavorite(movie)}
            >
              {isFavorite ? 'In My List' : 'My List'}
            </button>
            <button className="btn" type="button" onClick={handleMarkWatched}>
              {saved?.completed ? 'Reset' : 'Mark watched'}
            </button>
          </div>
        </div>

        {upNext.length > 0 && (
          <div className="upnext">
            <div className="upnext-label">Up Next</div>
            <div className="upnext-grid">
              {upNext.map((next) => {
                const thumb = posterSrc(next);
                return (
                  <button
                    key={next.drive_file_id}
                    className="un-item"
                    type="button"
                    onClick={() => handleSelectNext(next)}
                  >
                    <div className="un-thumb">
                      {thumb ? (
                        <img alt="" loading="lazy" referrerPolicy="no-referrer" src={thumb} />
                      ) : (
                        <span>{next.title.slice(0, 2).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="un-meta">
                      <strong>{next.title}</strong>
                      {next.year && <span>{next.year}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
