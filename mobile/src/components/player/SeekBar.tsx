import { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { computeScrubPosition } from '@shared/playback';

interface SeekBarProps {
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  onScrubStart: () => void;
  onScrubChange?: (time: number) => void;
  onSeekTo: (time: number) => void;
  onScrubEnd: (didSeek: boolean) => void;
}

export function SeekBar({
  currentTime,
  duration,
  bufferedEnd,
  onScrubStart,
  onScrubChange,
  onSeekTo,
  onScrubEnd,
}: SeekBarProps) {
  const widthRef = useRef(0);
  const grantXRef = useRef(0);
  const durationRef = useRef(duration);
  durationRef.current = duration;

  const callbacksRef = useRef({ onScrubStart, onScrubChange, onSeekTo, onScrubEnd });
  callbacksRef.current = { onScrubStart, onScrubChange, onSeekTo, onScrubEnd };

  const [dragging, setDragging] = useState(false);
  const [scrubTime, setScrubTime] = useState<number | null>(null);

  const handleLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          setDragging(true);
          callbacksRef.current.onScrubStart();
          const startX = evt.nativeEvent.locationX;
          grantXRef.current = startX;
          const result = computeScrubPosition(
            startX,
            0,
            widthRef.current,
            durationRef.current,
          );
          if (result) {
            setScrubTime(result.time);
            callbacksRef.current.onScrubChange?.(result.time);
          }
        },
        onPanResponderMove: (_evt, gestureState) => {
          const result = computeScrubPosition(
            grantXRef.current + gestureState.dx,
            0,
            widthRef.current,
            durationRef.current,
          );
          if (result) {
            setScrubTime(result.time);
            callbacksRef.current.onScrubChange?.(result.time);
          }
        },
        onPanResponderRelease: (_evt, gestureState) => {
          const result = computeScrubPosition(
            grantXRef.current + gestureState.dx,
            0,
            widthRef.current,
            durationRef.current,
          );
          setDragging(false);
          setScrubTime(null);
          if (result) {
            callbacksRef.current.onSeekTo(result.time);
          }
          callbacksRef.current.onScrubEnd(Boolean(result));
        },
        onPanResponderTerminate: () => {
          setDragging(false);
          setScrubTime(null);
          callbacksRef.current.onScrubEnd(false);
        },
      }),
    [],
  );

  const displayTime = dragging && scrubTime !== null ? scrubTime : currentTime;
  const playedPct =
    duration > 0 ? Math.max(0, Math.min(100, (displayTime / duration) * 100)) : 0;
  const bufferedPct =
    duration > 0 && bufferedEnd > 0
      ? Math.max(0, Math.min(100, (bufferedEnd / duration) * 100))
      : 0;

  return (
    <View
      collapsable={false}
      style={styles.hitArea}
      onLayout={handleLayout}
      accessibilityRole="adjustable"
      accessibilityLabel="Seek bar"
      {...panResponder.panHandlers}
    >
      <View style={styles.track} pointerEvents="none">
        <View style={[styles.buffered, { width: `${bufferedPct}%` }]} />
        <View style={[styles.played, { width: `${playedPct}%` }]} />
      </View>
      <View
        pointerEvents="none"
        style={[
          styles.thumb,
          dragging ? styles.thumbActive : null,
          { left: `${playedPct}%` },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hitArea: {
    width: '100%',
    height: 36,
    justifyContent: 'center',
    position: 'relative',
  },
  track: {
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    overflow: 'hidden',
    position: 'relative',
  },
  buffered: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  played: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#ffffff',
  },
  thumb: {
    position: 'absolute',
    width: 12,
    height: 12,
    marginLeft: -6,
    borderRadius: 6,
    backgroundColor: '#ffffff',
  },
  thumbActive: {
    width: 16,
    height: 16,
    marginLeft: -8,
    borderRadius: 8,
  },
});
