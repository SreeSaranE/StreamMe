import { StyleSheet, Text, View } from 'react-native';
import { findActiveSubtitleCue, type SubtitleCue } from '@shared/playback';
import type { SubtitleSize } from '@shared/types';

interface SubtitleOverlayProps {
  cues: readonly SubtitleCue[];
  currentTime: number;
  subtitleSize: SubtitleSize;
  controlsVisible: boolean;
  isFullscreen: boolean;
}

const FONT_SIZES: Record<SubtitleSize, number> = {
  small: 13,
  medium: 16,
  large: 20,
};

export function SubtitleOverlay({
  cues,
  currentTime,
  subtitleSize,
  controlsVisible,
  isFullscreen,
}: SubtitleOverlayProps) {
  const text = findActiveSubtitleCue(cues, currentTime);
  if (!text) return null;

  const fontSize = FONT_SIZES[subtitleSize] + (isFullscreen ? 2 : 0);
  const bottomOffset = controlsVisible ? (isFullscreen ? 88 : 74) : isFullscreen ? 28 : 16;

  return (
    <View pointerEvents="none" style={[styles.container, { bottom: bottomOffset }]}>
      <View style={styles.pill}>
        <Text style={[styles.text, { fontSize, lineHeight: Math.round(fontSize * 1.32) }]}>
          {text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  pill: {
    maxWidth: '92%',
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
  },
  text: {
    color: '#ffffff',
    textAlign: 'center',
    fontWeight: '500',
  },
});
