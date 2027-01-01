import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { driveUrl, type Movie } from '../api.ts';
import { formatEpisodeCode, getUpNext, isEpisode } from '../catalog.ts';
import {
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
import type { AudioChoice, PlayerProps, WebkitVideoElement } from './player/types.ts';
import { useAudioTracks } from './player/useAudioTracks.ts';
import { usePlayerKeyboard } from './player/usePlayerKeyboard.ts';
import { useStageControls } from './player/useStageControls.ts';
import { useSubtitles } from './player/useSubtitles.ts';
import { useWatchProgress } from './player/useWatchProgress.ts';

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
  }, [movie.drive_file_id, movie.duration_seconds, prefs.defaultSpeed]);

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
    onClose: handleClose,
    onTogglePlay: togglePlay,
    onSeekBy: seekBy,
    onAdjustVolume: adjustVolume,
    onSelectNext: handleSelectNextShortcut,
    onToggleMute: toggleMute,
    onToggleCc: subtitles.toggleCc,
    onToggleFullscreen: stage.toggleFullscreen,
  });

  const stageClass = [
    'video-stage',
    stage.touchMode ? 'is-touch' : '',
    !stage.controlsVisible && playing && !stage.menuOpen && !stage.isScrubbing ? 'controls-hidden' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const showCenterPlayPause =
    !audio.buffering && !stage.menuOpen && (!playing || (stage.touchMode && stage.controlsVisible));
  const showUpNextOverlay = shouldShowUpNextPrompt(
    currentTime,
    duration,
    Boolean(nextItem),
    upNextDismissed,
    ended,
  );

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
            aria-label="Back to library"
          >
            <Icon name="back" size={18} />
          </button>
          <span className="stage-title">{stageTitle}</span>
        </div>

        <video
          key={movie.drive_file_id}
          ref={videoRef}
          className={`video-el sub-${prefs.subtitleSize}`}
          src={driveUrl(movie.drive_file_id, movie.mime_type, movie.size)}
          autoPlay
          playsInline
          preload="metadata"
          onClick={(e) => stage.handleVideoClick(e, { togglePlay, seekBy })}
          onDoubleClick={stage.handleVideoDoubleClick}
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
            stage.setTracksMenuOpen((o) => !o);
          }}
          onSelectAudio={handleSelectAudio}
          onSelectSubtitle={handleSelectSubtitle}
          onSearchLangChange={subtitles.setSearchLang}
          onSearchOnline={(lang, query) => void subtitles.searchOnline(lang, query)}
          onDownloadOnline={(candidate) => void handleDownloadOnlineSubtitle(candidate)}
          onSaveOnlineLocal={(track) => void subtitles.saveOnlineLocal(track)}
          onDeleteOnline={(track) => void subtitles.deleteOnline(track)}
          onToggleSpeedMenu={() => {
            stage.setTracksMenuOpen(false);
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
