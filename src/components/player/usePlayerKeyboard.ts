import { useEffect } from 'react';

interface UsePlayerKeyboardOptions {
  skipSeconds: number;
  hasNext: boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onSeekBy: (delta: number) => void;
  onAdjustVolume: (delta: number) => void;
  onSelectNext: () => void;
  onToggleMute: () => void;
  onToggleCc: () => void;
  onToggleFullscreen: () => void;
}

export function usePlayerKeyboard({
  skipSeconds,
  hasNext,
  onClose,
  onTogglePlay,
  onSeekBy,
  onAdjustVolume,
  onSelectNext,
  onToggleMute,
  onToggleCc,
  onToggleFullscreen,
}: UsePlayerKeyboardOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.matches('input, textarea, select') || target.isContentEditable)) {
        if (target.tagName !== 'INPUT' || (target as HTMLInputElement).type !== 'range') return;
      }
      if (e.key === 'Escape') {
        const doc = document as Document & { webkitFullscreenElement?: Element | null };
        if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
        onClose();
      } else if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSeekBy(-skipSeconds);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSeekBy(skipSeconds);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onAdjustVolume(0.05);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onAdjustVolume(-0.05);
      } else if (e.shiftKey && e.key.toLowerCase() === 'n' && hasNext) {
        e.preventDefault();
        onSelectNext();
      } else if (e.key.toLowerCase() === 'm') {
        onToggleMute();
      } else if (e.key.toLowerCase() === 'c') {
        onToggleCc();
      } else if (e.key.toLowerCase() === 'f') {
        onToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    onClose,
    onTogglePlay,
    onSeekBy,
    onAdjustVolume,
    hasNext,
    onSelectNext,
    skipSeconds,
    onToggleMute,
    onToggleCc,
    onToggleFullscreen,
  ]);
}
