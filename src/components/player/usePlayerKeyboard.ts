import { useEffect } from 'react';

interface UsePlayerKeyboardOptions {
  skipSeconds: number;
  hasNext: boolean;
  hasOpenOverlay: boolean;
  onCloseOverlay: () => void;
  onClose: () => void;
  onTogglePlay: () => void;
  onSeekBy: (delta: number) => void;
  onSeekPercent: (pct: number) => void;
  onStepSpeed: (dir: -1 | 1) => void;
  onAdjustVolume: (delta: number) => void;
  onSelectNext: () => void;
  onToggleMute: () => void;
  onToggleCc: () => void;
  onToggleFullscreen: () => void;
  onToggleHelp: () => void;
}

export function usePlayerKeyboard({
  skipSeconds,
  hasNext,
  hasOpenOverlay,
  onCloseOverlay,
  onClose,
  onTogglePlay,
  onSeekBy,
  onSeekPercent,
  onStepSpeed,
  onAdjustVolume,
  onSelectNext,
  onToggleMute,
  onToggleCc,
  onToggleFullscreen,
  onToggleHelp,
}: UsePlayerKeyboardOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.matches('input, textarea, select') || target.isContentEditable)) {
        if (target.tagName !== 'INPUT' || (target as HTMLInputElement).type !== 'range') return;
      }
      const lower = e.key.toLowerCase();
      const noMod = !e.metaKey && !e.ctrlKey && !e.altKey;
      if (e.key === 'Escape') {
        const doc = document as Document & { webkitFullscreenElement?: Element | null };
        if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
        if (hasOpenOverlay) {
          e.preventDefault();
          onCloseOverlay();
          return;
        }
        onClose();
      } else if (noMod && (e.code === 'Space' || lower === 'k')) {
        e.preventDefault();
        onTogglePlay();
      } else if (noMod && (e.key === 'ArrowLeft' || lower === 'j')) {
        e.preventDefault();
        onSeekBy(-skipSeconds);
      } else if (noMod && (e.key === 'ArrowRight' || lower === 'l')) {
        e.preventDefault();
        onSeekBy(skipSeconds);
      } else if (noMod && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        onSeekPercent(Number(e.key) / 10);
      } else if (noMod && (e.key === '<' || (e.shiftKey && e.key === ','))) {
        e.preventDefault();
        onStepSpeed(-1);
      } else if (noMod && (e.key === '>' || (e.shiftKey && e.key === '.'))) {
        e.preventDefault();
        onStepSpeed(1);
      } else if (noMod && (e.key === '?' || (e.shiftKey && e.key === '/'))) {
        e.preventDefault();
        onToggleHelp();
      } else if (noMod && e.key === 'ArrowUp') {
        e.preventDefault();
        onAdjustVolume(0.05);
      } else if (noMod && e.key === 'ArrowDown') {
        e.preventDefault();
        onAdjustVolume(-0.05);
      } else if (noMod && e.shiftKey && lower === 'n' && hasNext) {
        e.preventDefault();
        onSelectNext();
      } else if (noMod && lower === 'm') {
        onToggleMute();
      } else if (noMod && lower === 'c') {
        onToggleCc();
      } else if (noMod && lower === 'f') {
        onToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    hasOpenOverlay,
    onCloseOverlay,
    onClose,
    onTogglePlay,
    onSeekBy,
    onSeekPercent,
    onStepSpeed,
    onAdjustVolume,
    hasNext,
    onSelectNext,
    skipSeconds,
    onToggleMute,
    onToggleCc,
    onToggleFullscreen,
    onToggleHelp,
  ]);
}
