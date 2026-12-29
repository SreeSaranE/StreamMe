import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import {
  getTapSkipZone,
  isTouchPointer,
  resolveVideoSurfaceTap,
  type TapSkipZone,
} from '../../playback.ts';
import type { WebkitVideoElement } from './types.ts';

interface UseStageControlsOptions {
  movieId: string;
  stageRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<WebkitVideoElement | null>;
  playing: boolean;
  skipSeconds: number;
}

export function useStageControls({
  movieId,
  stageRef,
  videoRef,
  playing,
  skipSeconds,
}: UseStageControlsOptions) {
  const hideTimerRef = useRef<number | undefined>(undefined);
  const tapTimerRef = useRef<number | undefined>(undefined);
  const skipHudTimerRef = useRef<number | undefined>(undefined);
  const volHudTimerRef = useRef<number | undefined>(undefined);
  const lastTouchTapRef = useRef<{ time: number; zone: TapSkipZone }>({ time: 0, zone: 'center' });
  const lastPointerTypeRef = useRef<string>('mouse');

  const [controlsVisible, setControlsVisible] = useState(true);
  const [touchMode, setTouchMode] = useState<boolean>(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches),
  );
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [tracksMenuOpen, setTracksMenuOpen] = useState(false);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [skipHud, setSkipHud] = useState<{ side: 'left' | 'right'; seconds: number } | null>(null);
  const [volHud, setVolHud] = useState<string | null>(null);

  const menuOpen = speedMenuOpen || tracksMenuOpen;

  const closeMenus = useCallback(() => {
    setSpeedMenuOpen(false);
    setTracksMenuOpen(false);
  }, []);

  const scheduleHide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    const v = videoRef.current;
    if (v && !v.paused && !menuOpen && !isScrubbing) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, touchMode ? 3200 : 2400);
    }
  }, [isScrubbing, menuOpen, touchMode, videoRef]);

  const hideControlsNow = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    setControlsVisible(false);
  }, []);

  const cancelHide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
  }, []);

  const showVolHud = useCallback((label: string) => {
    setVolHud(label);
    window.clearTimeout(volHudTimerRef.current);
    volHudTimerRef.current = window.setTimeout(() => setVolHud(null), 900);
  }, []);

  useEffect(() => {
    setTracksMenuOpen(false);
    setSpeedMenuOpen(false);
    setControlsVisible(true);
    setIsScrubbing(false);
    setSkipHud(null);
    setVolHud(null);
    window.clearTimeout(tapTimerRef.current);
    window.clearTimeout(skipHudTimerRef.current);
    window.clearTimeout(volHudTimerRef.current);
    lastTouchTapRef.current = { time: 0, zone: 'center' };
  }, [movieId]);

  useEffect(() => {
    return () => {
      window.clearTimeout(hideTimerRef.current);
      window.clearTimeout(tapTimerRef.current);
      window.clearTimeout(skipHudTimerRef.current);
      window.clearTimeout(volHudTimerRef.current);
    };
  }, []);

  useEffect(() => {
    scheduleHide();
    return () => window.clearTimeout(hideTimerRef.current);
  }, [playing, menuOpen, isScrubbing, scheduleHide]);

  useEffect(() => {
    if (!isScrubbing) return;
    const endScrub = () => {
      setIsScrubbing(false);
      scheduleHide();
    };
    window.addEventListener('pointerup', endScrub);
    window.addEventListener('pointercancel', endScrub);
    return () => {
      window.removeEventListener('pointerup', endScrub);
      window.removeEventListener('pointercancel', endScrub);
    };
  }, [isScrubbing, scheduleHide]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [stageRef]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = () => closeMenus();
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, [menuOpen, closeMenus]);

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
  }, [stageRef, videoRef]);

  const onStagePointerDownCapture = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const pt = e.pointerType || 'mouse';
    lastPointerTypeRef.current = pt;
    setTouchMode(isTouchPointer(pt));
  }, []);

  const onStagePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse') scheduleHide();
    },
    [scheduleHide],
  );

  const onStagePointerLeave = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && playing && !menuOpen && !isScrubbing) {
        setControlsVisible(false);
      }
    },
    [isScrubbing, menuOpen, playing],
  );

  const getClickPointerType = (e: MouseEvent<HTMLVideoElement>) =>
    (e.nativeEvent as globalThis.PointerEvent).pointerType || lastPointerTypeRef.current;

  const handleVideoClick = useCallback(
    (
      e: MouseEvent<HTMLVideoElement>,
      actions: { togglePlay: () => void; seekBy: (delta: number, reveal?: boolean) => void },
    ) => {
      const pointerType = getClickPointerType(e);
      if (isTouchPointer(pointerType) && !menuOpen) {
        const rect = e.currentTarget.getBoundingClientRect();
        const zone = getTapSkipZone(e.clientX, rect.left, rect.width);
        if (zone !== 'center') {
          const now = Date.now();
          if (now - lastTouchTapRef.current.time <= 300 && lastTouchTapRef.current.zone === zone) {
            window.clearTimeout(tapTimerRef.current);
            lastTouchTapRef.current = { time: now, zone };
            actions.seekBy(zone === 'left' ? -skipSeconds : skipSeconds, false);
            setSkipHud((prev) => ({
              side: zone,
              seconds: prev?.side === zone ? prev.seconds + skipSeconds : skipSeconds,
            }));
            window.clearTimeout(skipHudTimerRef.current);
            skipHudTimerRef.current = window.setTimeout(() => setSkipHud(null), 750);
            return;
          }
          lastTouchTapRef.current = { time: now, zone };
          window.clearTimeout(tapTimerRef.current);
          const action = resolveVideoSurfaceTap({
            pointerType,
            controlsVisible,
            playing,
            menuOpen,
          });
          tapTimerRef.current = window.setTimeout(() => {
            if (action === 'show-controls') scheduleHide();
            else if (action === 'hide-controls') hideControlsNow();
          }, 240);
          return;
        }
        window.clearTimeout(tapTimerRef.current);
        lastTouchTapRef.current = { time: 0, zone: 'center' };
      }

      const action = resolveVideoSurfaceTap({
        pointerType,
        controlsVisible,
        playing,
        menuOpen,
      });
      if (action === 'close-menus') {
        closeMenus();
        scheduleHide();
      } else if (action === 'toggle-play') {
        actions.togglePlay();
      } else if (action === 'show-controls') {
        scheduleHide();
      } else {
        hideControlsNow();
      }
    },
    [closeMenus, controlsVisible, hideControlsNow, menuOpen, playing, scheduleHide, skipSeconds],
  );

  const handleVideoDoubleClick = useCallback(
    (e: MouseEvent<HTMLVideoElement>) => {
      if (isTouchPointer(getClickPointerType(e))) return;
      toggleFullscreen();
    },
    [toggleFullscreen],
  );

  return {
    controlsVisible,
    touchMode,
    isScrubbing,
    setIsScrubbing,
    isFullscreen,
    tracksMenuOpen,
    setTracksMenuOpen,
    speedMenuOpen,
    setSpeedMenuOpen,
    menuOpen,
    closeMenus,
    skipHud,
    volHud,
    showVolHud,
    scheduleHide,
    cancelHide,
    toggleFullscreen,
    onStagePointerDownCapture,
    onStagePointerMove,
    onStagePointerLeave,
    handleVideoClick,
    handleVideoDoubleClick,
  };
}
