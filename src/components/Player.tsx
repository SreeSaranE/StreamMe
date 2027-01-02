import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { driveUrl, type Movie } from '../api.ts';
import {
  EXTRA_SEASON,
  formatEpisodeCode,
  formatSeasonLabel,
  getUpNext,
  isEpisode,
  sortEpisodes,
  sortSeasons,
} from '../catalog.ts';
import {
  formatDuration,
  isInternalAudioPause,
  resumeAt,
  shouldShowUpNextPrompt,
  stepVolume,
} from '../playback.ts';
import type { PlaybackSpeed } from '../preferences.ts';
import { Icon } from './Icons.tsx';
import { PlayerControls } from './player/PlayerControls.tsx';
import { PlayerDetails } from './player/PlayerDetails.tsx';
import { SidecarAudio } from './player/SidecarAudio.tsx';
import { StageOverlays } from './player/StageOverlays.tsx';
import { SPEEDS, type AudioChoice, type PlayerProps, type WebkitVideoElement } from './player/types.ts';
import { useAudioTracks } from './player/useAudioTracks.ts';
import { usePlayerKeyboard } from './player/usePlayerKeyboard.ts';
import { useStageControls } from './player/useStageControls.ts';
import { useSubtitles } from './player/useSubtitles.ts';
import { useWatchProgress } from './player/useWatchProgress.ts';

export default function Player({
  movie,
  movies,
  progress: allProgress,
  saved,
  isFavorite,
  prefs,
  onUpdatePrefs,
  onNotify,
  onProgress,
  onClearProgress,
  onFavorite,
  onSelectMovie,
  onClose,
}: PlayerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<WebkitVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(movie.duration_seconds ?? 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(prefs.defaultSpeed);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [epDrawerSeason, setEpDrawerSeason] = useState<number>(() => movie.season ?? 1);

  const resetTime = useCallback(() => setCurrentTime(0), []);

  const subtitles = useSubtitles({
    movie,
    autoSubtitles: prefs.autoSubtitles,
    videoRef,
  });

  const audio = useAudioTracks({
    movie,
    videoRef,
    audioRef,
    volume,
    muted,
    speed,
    onPlayingChange: setPlaying,
    onError: setError,
  });

  const progress = useWatchProgress({
    movieId: movie.drive_file_id,
    saved,
    videoRef,
    onProgress,
    onClearProgress,
    onResetTime: resetTime,
  });

  const stage = useStageControls({
    movieId: movie.drive_file_id,
    stageRef,
    videoRef,
    playing,
    skipSeconds: prefs.skipSeconds,
  });

  const upNext = useMemo(() => getUpNext(movie, movies), [movies, movie]);
  const nextItem = upNext[0] ?? null;
  const nextItemLabel = nextItem
    ? isEpisode(nextItem)
      ? [formatEpisodeCode(nextItem.season, nextItem.episode), nextItem.title]
          .filter(Boolean)
          .join(' · ')
      : nextItem.title
    : '';
  const episodeCode = isEpisode(movie) ? formatEpisodeCode(movie.season, movie.episode) : '';
  const collectionCount = useMemo(() => {
    if (isEpisode(movie) || !movie.collection_name?.trim()) return 0;
    const key = movie.collection_name.trim().toLowerCase();
    return movies.filter((m) => !isEpisode(m) && m.collection_name?.trim().toLowerCase() === key).length;
  }, [movie, movies]);
  const seriesEpisodes = useMemo(() => {
    if (!isEpisode(movie) || !movie.series_name?.trim()) return [];
    const key = movie.series_name.trim().toLowerCase();
    return sortEpisodes(
      movies.filter((m) => isEpisode(m) && m.series_name?.trim().toLowerCase() === key),
    );
  }, [movie, movies]);
  const seriesSeasons = useMemo(
    () => sortSeasons([...new Set(seriesEpisodes.map((e) => e.season ?? 1))]),
    [seriesEpisodes],
  );
  const drawerEpisodes = useMemo(
    () =>
      seriesSeasons.length > 1
        ? seriesEpisodes.filter((e) => (e.season ?? 1) === epDrawerSeason)
        : seriesEpisodes,
    [seriesEpisodes, seriesSeasons.length, epDrawerSeason],
  );
  const stageTitle =
    isEpisode(movie) && movie.series_name
      ? [movie.series_name, episodeCode, movie.episode_title].filter(Boolean).join(' · ')
      : movie.title;

  useEffect(() => {
    setError('');
    setCurrentTime(0);
    setDuration(movie.duration_seconds ?? 0);
    setBufferedEnd(0);
    setSpeed(prefs.defaultSpeed);
    setEnded(false);
    setUpNextDismissed(false);
    setNextCountdown(null);
    setEpisodesOpen(false);
    setShortcutsOpen(false);
    setEpDrawerSeason(movie.season ?? 1);
  }, [movie.drive_file_id, movie.duration_seconds, movie.season, prefs.defaultSpeed]);

  useEffect(() => {
    const videoEl = videoRef.current;
    const audioEl = audioRef.current;
    return () => {
      videoEl?.pause();
      audioEl?.pause();
    };
  }, [movie.drive_file_id]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const a = audioRef.current;
    if (audio.syncStateRef.current.audioBuffering) {
      audio.togglePlayWhileAudioBuffering();
      stage.scheduleHide();
      return;
    }
    if (v.paused) {
      v.play().catch(() => {});
      if (a && audio.activeSidecarAudio) {
        if (a.readyState < 3) {
          audio.pauseForAudioBuffer();
        } else {
          audio.syncAudioTime(v.currentTime, true);
          a.play().catch(() => {});
        }
      }
    } else {
      v.pause();
      a?.pause();
    }
    stage.scheduleHide();
  }, [audio, stage]);

  const seekBy = useCallback(
    (delta: number, revealControls = true) => {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration)) return;
      const next = Math.max(0, Math.min(v.duration, v.currentTime + delta));
      v.currentTime = next;
      audio.syncAudioTime(next, true);
      setCurrentTime(next);
      if (revealControls) stage.scheduleHide();
    },
    [audio, stage],
  );

  const seekTo = useCallback(
    (next: number) => {
      setCurrentTime(next);
      if (videoRef.current) videoRef.current.currentTime = next;
      audio.syncAudioTime(next, true);
    },
    [audio],
  );

  const seekPercent = useCallback(
    (fraction: number) => {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
      const clamped = Math.max(0, Math.min(1, fraction));
      const next = clamped * v.duration;
      v.currentTime = next;
      audio.syncAudioTime(next, true);
      setCurrentTime(next);
      stage.showVolHud(`${Math.round(clamped * 100)}%`);
      stage.scheduleHide();
    },
    [audio, stage],
  );

  const stepSpeed = useCallback(
    (dir: -1 | 1) => {
      const idx = SPEEDS.indexOf(speed);
      const nextIdx = Math.max(0, Math.min(SPEEDS.length - 1, (idx === -1 ? 1 : idx) + dir));
      const next = SPEEDS[nextIdx];
      setSpeed(next);
      if (videoRef.current) videoRef.current.playbackRate = next;
      if (audioRef.current) audioRef.current.playbackRate = next;
      stage.showVolHud(`${next}x`);
      stage.scheduleHide();
    },
    [speed, stage],
  );

  const adjustVolume = useCallback(
    (delta: number) => {
      const { volume: nextVol, muted: nextMuted } = stepVolume(volume, muted, delta);
      const v = videoRef.current;
      const a = audioRef.current;
      setVolume(nextVol);
      setMuted(nextMuted);
      if (v) {
        v.volume = nextVol;
        v.muted = audio.activeSidecarAudio ? true : nextMuted;
      }
      if (a) {
        a.volume = nextVol;
        a.muted = nextMuted;
      }
      stage.showVolHud(nextMuted ? 'Muted' : `${Math.round(nextVol * 100)}%`);
      stage.scheduleHide();
    },
    [audio.activeSidecarAudio, muted, stage, volume],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const nextMuted = !prev;
      if (!nextMuted && volume === 0) {
        setVolume(0.8);
      }
      return nextMuted;
    });
  }, [volume]);

  const handleVolumeChange = useCallback(
    (val: number) => {
      const v = videoRef.current;
      const a = audioRef.current;
      setVolume(val);
      setMuted(val === 0);
      if (v) {
        v.volume = val;
        v.muted = audio.activeSidecarAudio ? true : val === 0;
      }
      if (a) {
        a.volume = val;
        a.muted = val === 0;
      }
    },
    [audio.activeSidecarAudio],
  );

  const handleSpeedChange = useCallback(
    (next: PlaybackSpeed) => {
      setSpeed(next);
      if (videoRef.current) videoRef.current.playbackRate = next;
      if (audioRef.current) audioRef.current.playbackRate = next;
      stage.setSpeedMenuOpen(false);
    },
    [stage],
  );

  const handleSelectAudio = useCallback(
    (choice: AudioChoice) => {
      audio.selectAudio(choice);
      stage.setTracksMenuOpen(false);
    },
    [audio, stage],
  );

  const handleSelectSubtitle = useCallback(
    (id: string | null) => {
      subtitles.selectSubtitle(id);
      stage.setTracksMenuOpen(false);
    },
    [stage, subtitles],
  );

  const handleDownloadOnlineSubtitle = useCallback(
    async (candidate: Parameters<typeof subtitles.downloadOnline>[0]) => {
      const ok = await subtitles.downloadOnline(candidate);
      if (ok) {
        stage.setTracksMenuOpen(false);
      }
    },
    [stage, subtitles],
  );

  const handleSaveOnlineLocal = useCallback(
    async (track: Parameters<typeof subtitles.saveOnlineLocal>[0]) => {
      const filename = await subtitles.saveOnlineLocal(track);
      if (filename) onNotify(`Saved ${filename}`);
    },
    [subtitles, onNotify],
  );

  const hasOpenOverlay = stage.menuOpen || episodesOpen || shortcutsOpen;
  const closeAllOverlays = useCallback(() => {
    stage.closeMenus();
    setEpisodesOpen(false);
    setShortcutsOpen(false);
  }, [stage]);

  const toggleEpisodesDrawer = useCallback(() => {
    stage.closeMenus();
    setShortcutsOpen(false);
    setEpisodesOpen((prev) => {
      const next = !prev;
      if (next && seriesSeasons.length > 0 && !seriesSeasons.includes(epDrawerSeason)) {
        setEpDrawerSeason(seriesSeasons.includes(movie.season ?? 1) ? movie.season ?? 1 : seriesSeasons[0]);
      }
      return next;
    });
  }, [stage, seriesSeasons, epDrawerSeason, movie.season]);

  const toggleShortcutsOverlay = useCallback(() => {
    stage.closeMenus();
    setEpisodesOpen(false);
    setShortcutsOpen((prev) => !prev);
  }, [stage]);

  useEffect(() => {
    if (episodesOpen || shortcutsOpen) {
      stage.cancelHide();
    }
  }, [episodesOpen, shortcutsOpen, stage]);

  const handleClose = useCallback(() => {
    progress.save();
    onClose();
  }, [progress, onClose]);

  const handleSelectNext = useCallback(
    (nextMovie: Movie) => {
      progress.save();
      onSelectMovie(nextMovie);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [progress, onSelectMovie],
  );

  const handleSelectNextShortcut = useCallback(() => {
    if (nextItem) handleSelectNext(nextItem);
  }, [nextItem, handleSelectNext]);

  useEffect(() => {
    if (nextCountdown === null || !nextItem) return;
    if (nextCountdown <= 0) {
      setNextCountdown(null);
      handleSelectNext(nextItem);
      return;
    }
    const timer = window.setTimeout(() => setNextCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, nextItem, handleSelectNext]);

  usePlayerKeyboard({
    skipSeconds: prefs.skipSeconds,
    hasNext: Boolean(nextItem),
    hasOpenOverlay,
    onCloseOverlay: closeAllOverlays,
    onClose: handleClose,
    onTogglePlay: togglePlay,
    onSeekBy: seekBy,
    onSeekPercent: seekPercent,
    onStepSpeed: stepSpeed,
    onAdjustVolume: adjustVolume,
    onSelectNext: handleSelectNextShortcut,
    onToggleMute: toggleMute,
    onToggleCc: subtitles.toggleCc,
    onToggleFullscreen: stage.toggleFullscreen,
    onToggleHelp: toggleShortcutsOverlay,
  });

  const stageClass = [
    'video-stage',
    stage.touchMode ? 'is-touch' : '',
    !stage.controlsVisible && playing && !hasOpenOverlay && !stage.isScrubbing ? 'controls-hidden' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const showCenterPlayPause =
    !audio.buffering && !hasOpenOverlay && (!playing || (stage.touchMode && stage.controlsVisible));
  const showUpNextOverlay =
    !hasOpenOverlay &&
    shouldShowUpNextPrompt(currentTime, duration, Boolean(nextItem), upNextDismissed, ended);

  return (
    <div className="player-wrap">
      <div
        ref={stageRef}
        className={stageClass}
        onPointerDownCapture={stage.onStagePointerDownCapture}
        onPointerMove={stage.onStagePointerMove}
        onPointerLeave={stage.onStagePointerLeave}
      >
        <div className="stage-top" onPointerDown={stage.scheduleHide}>
          <button
            className="p-btn"
            type="button"
            onClick={handleClose}
            title="Back (Esc)"
            aria-label="Back to library"
          >
            <Icon name="back" size={18} />
          </button>
          <span className="stage-title">{stageTitle}</span>
          <div className="stage-top-actions">
            {seriesEpisodes.length > 1 && (
              <button
                className={episodesOpen ? 'p-btn on stage-ep-btn' : 'p-btn stage-ep-btn'}
                type="button"
                aria-expanded={episodesOpen}
                aria-label="Episodes"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleEpisodesDrawer();
                }}
              >
                <Icon name="list" size={16} />
                <span>Episodes</span>
              </button>
            )}
            <button
              className={shortcutsOpen ? 'p-btn on desktop-only' : 'p-btn desktop-only'}
              type="button"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              aria-expanded={shortcutsOpen}
              onClick={(e) => {
                e.stopPropagation();
                toggleShortcutsOverlay();
              }}
            >
              <Icon name="help" size={16} />
            </button>
          </div>
        </div>

        <video
          key={movie.drive_file_id}
          ref={videoRef}
          className={`video-el sub-${prefs.subtitleSize}`}
          src={driveUrl(movie.drive_file_id, movie.mime_type, movie.size)}
          autoPlay
          playsInline
          preload="metadata"
          onClick={(e) => {
            if (episodesOpen || shortcutsOpen) {
              setEpisodesOpen(false);
              setShortcutsOpen(false);
              stage.scheduleHide();
              return;
            }
            stage.handleVideoClick(e, { togglePlay, seekBy });
          }}
          onDoubleClick={(e) => {
            if (episodesOpen || shortcutsOpen) return;
            stage.handleVideoDoubleClick(e);
          }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget as WebkitVideoElement;
            v.playbackRate = speed;
            v.volume = volume;
            v.muted = audio.activeSidecarAudio ? true : muted;
            setDuration(Number.isFinite(v.duration) ? v.duration : movie.duration_seconds ?? 0);
            if (prefs.resumeMode === 'auto') {
              const at = resumeAt(saved?.position_seconds, v.duration);
              if (at) v.currentTime = at;
            }
            audio.syncNativeTracksFromVideo(v);
            setCurrentTime(v.currentTime);
            progress.markReady();
            audio.applySyncState({ ...audio.syncStateRef.current, videoBuffering: false });
          }}
          onPlay={() => {
            if (ended) {
              setEnded(false);
              setNextCountdown(null);
            }
            const v = videoRef.current;
            const a = audioRef.current;
            if (v && audio.activeSidecarAudio && audio.syncStateRef.current.audioBuffering) {
              audio.applySyncState({ ...audio.syncStateRef.current, resumeAfterAudio: true });
              v.pause();
              return;
            }
            setPlaying(true);
            if (v && a && audio.activeSidecarAudio) {
              audio.syncAudioTime(v.currentTime);
              a.play().catch(() => {});
            }
          }}
          onPause={() => {
            if (isInternalAudioPause(audio.syncStateRef.current)) return;
            setPlaying(false);
            audioRef.current?.pause();
            progress.save();
          }}
          onWaiting={() => {
            audio.applySyncState({ ...audio.syncStateRef.current, videoBuffering: true });
            audioRef.current?.pause();
          }}
          onPlaying={() => {
            const v = videoRef.current;
            const a = audioRef.current;
            audio.applySyncState({ ...audio.syncStateRef.current, videoBuffering: false });
            if (v && audio.activeSidecarAudio && audio.syncStateRef.current.audioBuffering) {
              audio.applySyncState({ ...audio.syncStateRef.current, resumeAfterAudio: true });
              v.pause();
              return;
            }
            if (v && a && audio.activeSidecarAudio) {
              audio.syncAudioTime(v.currentTime);
              a.play().catch(() => {});
            }
          }}
          onCanPlay={() => audio.applySyncState({ ...audio.syncStateRef.current, videoBuffering: false })}
          onSeeking={(e) => {
            if (ended) {
              setEnded(false);
              setNextCountdown(null);
            }
            const v = e.currentTarget;
            audio.syncAudioTime(v.currentTime, true);
            const a = audioRef.current;
            if (audio.activeSidecarAudio && a && a.readyState < 3 && !v.paused) {
              audio.pauseForAudioBuffer();
            }
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setCurrentTime(v.currentTime);
            const a = audioRef.current;
            if (
              audio.activeSidecarAudio &&
              a &&
              !v.paused &&
              !a.paused &&
              a.readyState >= 2 &&
              Math.abs(a.currentTime - v.currentTime) > 0.35
            ) {
              audio.syncAudioTime(v.currentTime, true);
            }
            progress.maybePeriodicSave();
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onSeeked={(e) => {
            const v = e.currentTarget;
            audio.syncAudioTime(v.currentTime, true);
            const a = audioRef.current;
            if (audio.activeSidecarAudio && a && a.readyState < 3 && !v.paused) {
              audio.pauseForAudioBuffer();
            }
            progress.save();
          }}
          onEnded={() => {
            audio.applySyncState({
              ...audio.syncStateRef.current,
              audioBuffering: false,
              resumeAfterAudio: false,
            });
            audioRef.current?.pause();
            progress.save(true);
            setEnded(true);
            setUpNextDismissed(false);
            if (prefs.autoPlayNext && nextItem) {
              setNextCountdown(5);
            }
          }}
          onError={() => {
            audio.applySyncState({
              videoBuffering: false,
              audioBuffering: false,
              resumeAfterAudio: false,
            });
            setError('Cannot play this file. Check codec compatibility (MP4 H.264 + AAC) or Drive access.');
          }}
        >
          {subtitles.subtitleUrl && subtitles.activeSub && (
            <track
              key={subtitles.subtitleUrl}
              kind="subtitles"
              label={subtitles.activeSub.label}
              srcLang={subtitles.activeSub.lang || 'en'}
              src={subtitles.subtitleUrl}
              default
            />
          )}
        </video>

        {audio.activeSidecarAudio && (
          <SidecarAudio
            track={audio.activeSidecarAudio}
            audioRef={audioRef}
            videoRef={videoRef}
            volume={volume}
            muted={muted}
            speed={speed}
            isAudioBuffering={() => audio.syncStateRef.current.audioBuffering}
            onPauseForBuffer={audio.pauseForAudioBuffer}
            onAudioReady={audio.handleAudioReady}
            onAudioError={audio.handleAudioError}
          />
        )}

        <StageOverlays
          buffering={audio.buffering}
          playing={playing}
          showCenterPlayPause={showCenterPlayPause}
          volHud={stage.volHud}
          skipHud={stage.skipHud}
          showUpNextOverlay={showUpNextOverlay}
          nextItem={nextItem}
          nextItemLabel={nextItemLabel}
          nextCountdown={nextCountdown}
          onTogglePlay={togglePlay}
          onPlayNext={handleSelectNext}
          onDismissUpNext={() => {
            setUpNextDismissed(true);
            setNextCountdown(null);
          }}
        />

        {episodesOpen && seriesEpisodes.length > 1 && (
          <aside
            className="ep-drawer"
            aria-label="Episodes"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="ep-drawer-head">
              <strong>{movie.series_name || 'Episodes'}</strong>
              <button
                type="button"
                className="p-btn"
                aria-label="Close episodes"
                onClick={() => setEpisodesOpen(false)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            {seriesSeasons.length > 1 && (
              <div className="ep-drawer-seasons" role="tablist" aria-label="Seasons">
                {seriesSeasons.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="tab"
                    aria-selected={epDrawerSeason === s}
                    className={epDrawerSeason === s ? 'active' : ''}
                    onClick={() => setEpDrawerSeason(s)}
                  >
                    {s === EXTRA_SEASON ? 'Extra' : formatSeasonLabel(s)}
                  </button>
                ))}
              </div>
            )}
            <div className="ep-drawer-list">
              {drawerEpisodes.map((ep) => {
                const isCurrent = ep.drive_file_id === movie.drive_file_id;
                const p = allProgress[ep.drive_file_id];
                const pct =
                  p && p.duration_seconds > 0
                    ? Math.min(100, Math.round((p.position_seconds / p.duration_seconds) * 100))
                    : 0;
                const code = formatEpisodeCode(ep.season, ep.episode);
                const status = p?.completed ? 'Watched' : p ? `${pct}%` : '';
                const meta = [formatDuration(ep.duration_seconds), status].filter(Boolean).join(' · ');
                return (
                  <button
                    key={ep.drive_file_id}
                    type="button"
                    className={isCurrent ? 'ep-drawer-row active' : 'ep-drawer-row'}
                    onClick={() => {
                      setEpisodesOpen(false);
                      if (!isCurrent) handleSelectNext(ep);
                    }}
                  >
                    <span className="ep-drawer-code">{code || '—'}</span>
                    <div className="ep-drawer-body">
                      <div className="ep-drawer-title">{ep.episode_title || ep.title}</div>
                      {meta && <div className="ep-drawer-meta">{meta}</div>}
                      {p && (
                        <div className="ep-drawer-prog">
                          <span style={{ width: `${p.completed ? 100 : pct}%` }} />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        {shortcutsOpen && (
          <div
            className="shortcuts-backdrop"
            onClick={() => setShortcutsOpen(false)}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div
              className="shortcuts-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Keyboard shortcuts"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ep-drawer-head">
                <strong>Keyboard shortcuts</strong>
                <button
                  type="button"
                  className="p-btn"
                  aria-label="Close shortcuts"
                  onClick={() => setShortcutsOpen(false)}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
              <div className="shortcuts-grid">
                <div><kbd>Space</kbd> / <kbd>K</kbd><span>Play / Pause</span></div>
                <div><kbd>←</kbd> / <kbd>J</kbd><span>Back {prefs.skipSeconds}s</span></div>
                <div><kbd>→</kbd> / <kbd>L</kbd><span>Forward {prefs.skipSeconds}s</span></div>
                <div><kbd>0</kbd>–<kbd>9</kbd><span>Jump 0%–90%</span></div>
                <div><kbd>↑</kbd> / <kbd>↓</kbd><span>Volume ±5%</span></div>
                <div><kbd>&lt;</kbd> / <kbd>&gt;</kbd><span>Playback speed</span></div>
                <div><kbd>M</kbd><span>Mute / Unmute</span></div>
                <div><kbd>C</kbd><span>Toggle subtitles</span></div>
                <div><kbd>F</kbd><span>Fullscreen</span></div>
                <div><kbd>Shift+N</kbd><span>Next episode / movie</span></div>
                <div><kbd>?</kbd><span>Toggle shortcuts</span></div>
                <div><kbd>Esc</kbd><span>Close menu / Back</span></div>
              </div>
            </div>
          </div>
        )}

        <PlayerControls
          movieId={movie.drive_file_id}
          playing={playing}
          currentTime={currentTime}
          duration={duration}
          bufferedEnd={bufferedEnd}
          volume={volume}
          muted={muted}
          speed={speed}
          skipSeconds={prefs.skipSeconds}
          isScrubbing={stage.isScrubbing}
          isFullscreen={stage.isFullscreen}
          nextItem={nextItem}
          nextItemLabel={nextItemLabel}
          availableSubtitles={subtitles.availableSubtitles}
          audioChoices={audio.audioChoices}
          selectedSubId={subtitles.selectedSubId}
          selectedAudioKey={audio.selectedAudioKey}
          hasNonDefaultAudio={audio.hasNonDefaultAudio}
          subtitleSize={prefs.subtitleSize}
          tracksMenuOpen={stage.tracksMenuOpen}
          speedMenuOpen={stage.speedMenuOpen}
          searchLang={subtitles.searchLang}
          searchingSubtitles={subtitles.searching}
          autoFetchingSubtitles={subtitles.autoFetching}
          downloadingSubId={subtitles.downloadingSubId}
          onlineCandidates={subtitles.onlineCandidates}
          onlineConfigured={subtitles.onlineConfigured}
          onlineSearched={subtitles.onlineSearched}
          onlineError={subtitles.onlineError}
          onInteract={stage.scheduleHide}
          onScrubStart={() => {
            stage.setIsScrubbing(true);
            stage.cancelHide();
          }}
          onSeekTo={seekTo}
          onTogglePlay={togglePlay}
          onSeekBy={seekBy}
          onSelectNext={handleSelectNext}
          onToggleMute={toggleMute}
          onVolumeChange={handleVolumeChange}
          onToggleTracksMenu={() => {
            stage.setSpeedMenuOpen(false);
            setEpisodesOpen(false);
            setShortcutsOpen(false);
            stage.setTracksMenuOpen((o) => !o);
          }}
          onSelectAudio={handleSelectAudio}
          onSelectSubtitle={handleSelectSubtitle}
          onSubtitleSizeChange={(subtitleSize) => onUpdatePrefs({ subtitleSize })}
          onSearchLangChange={subtitles.setSearchLang}
          onSearchOnline={(lang, query) => void subtitles.searchOnline(lang, query)}
          onDownloadOnline={(candidate) => void handleDownloadOnlineSubtitle(candidate)}
          onSaveOnlineLocal={(track) => void handleSaveOnlineLocal(track)}
          onDeleteOnline={(track) => void subtitles.deleteOnline(track)}
          onToggleSpeedMenu={() => {
            stage.setTracksMenuOpen(false);
            setEpisodesOpen(false);
            setShortcutsOpen(false);
            stage.setSpeedMenuOpen((o) => !o);
          }}
          onSpeedChange={handleSpeedChange}
          onToggleFullscreen={stage.toggleFullscreen}
        />
      </div>

      <PlayerDetails
        movie={movie}
        duration={duration}
        episodeCode={episodeCode}
        collectionCount={collectionCount}
        saved={saved}
        isFavorite={isFavorite}
        error={error}
        saveError={progress.saveError}
        upNext={upNext}
        onFavorite={onFavorite}
        onMarkWatched={progress.handleMarkWatched}
        onSelectNext={handleSelectNext}
      />
    </div>
  );
}
