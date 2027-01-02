import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Reanimated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReduceMotion } from '@/hooks/useReduceMotion';

export interface BottomSheetModalProps {
  visible: boolean;
  onClose: () => void;
  onDismissed?: () => void;
  backdropAccessibilityLabel?: string;
  sheetStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

const SHEET_GLIDE_OFFSET_PX = 72;

const SHEET_OPEN_SPRING = {
  damping: 24,
  stiffness: 220,
  mass: 0.9,
  overshootClamping: false,
} as const;

const SHEET_CLOSE_DURATION_MS = 210;
const BACKDROP_OPEN_DURATION_MS = 240;
const BACKDROP_CLOSE_DURATION_MS = 200;
const KEYBOARD_ANIM_DURATION_MS = 180;

export function BottomSheetModal({
  visible,
  onClose,
  onDismissed,
  backdropAccessibilityLabel = 'Close sheet',
  sheetStyle,
  children,
}: BottomSheetModalProps) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();

  const [keepMounted, setKeepMounted] = useState(visible);
  const keepMountedRef = useRef(keepMounted);
  keepMountedRef.current = keepMounted;

  const onDismissedRef = useRef(onDismissed);
  onDismissedRef.current = onDismissed;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    onCloseRef.current();
  }, []);

  const finishExit = useCallback(() => {
    setKeepMounted(false);
    onDismissedRef.current?.();
  }, []);

  const sheetProgress = useSharedValue(visible ? 1 : 0);
  const backdropOpacity = useSharedValue(visible ? 1 : 0);
  const keyboardOffset = useSharedValue(0);

  useEffect(() => {
    if (!visible) {
      cancelAnimation(keyboardOffset);
      keyboardOffset.value = 0;
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const nextHeight = Math.max(0, e.endCoordinates.height);
      cancelAnimation(keyboardOffset);
      if (reduceMotion) {
        keyboardOffset.value = nextHeight;
      } else {
        keyboardOffset.value = withTiming(nextHeight, {
          duration: KEYBOARD_ANIM_DURATION_MS,
          easing: Easing.out(Easing.cubic),
        });
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      cancelAnimation(keyboardOffset);
      if (reduceMotion) {
        keyboardOffset.value = 0;
      } else {
        keyboardOffset.value = withTiming(0, {
          duration: KEYBOARD_ANIM_DURATION_MS,
          easing: Easing.out(Easing.cubic),
        });
      }
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible, reduceMotion, keyboardOffset]);

  useEffect(() => {
    if (visible) {
      setKeepMounted(true);
      cancelAnimation(sheetProgress);
      cancelAnimation(backdropOpacity);

      if (reduceMotion) {
        sheetProgress.value = 1;
        backdropOpacity.value = 1;
        return;
      }

      sheetProgress.value = withSpring(1, SHEET_OPEN_SPRING);
      backdropOpacity.value = withTiming(1, {
        duration: BACKDROP_OPEN_DURATION_MS,
        easing: Easing.out(Easing.cubic),
      });
      return;
    }

    if (!keepMountedRef.current) {
      return;
    }

    cancelAnimation(sheetProgress);
    cancelAnimation(backdropOpacity);

    if (reduceMotion) {
      sheetProgress.value = 0;
      backdropOpacity.value = 0;
      finishExit();
      return;
    }

    backdropOpacity.value = withTiming(0, {
      duration: BACKDROP_CLOSE_DURATION_MS,
      easing: Easing.inOut(Easing.cubic),
    });
    sheetProgress.value = withTiming(
      0,
      {
        duration: SHEET_CLOSE_DURATION_MS,
        easing: Easing.inOut(Easing.cubic),
      },
      (finished) => {
        'worklet';
        if (finished) {
          runOnJS(finishExit)();
        }
      },
    );
  }, [visible, reduceMotion, sheetProgress, backdropOpacity, finishExit]);

  useEffect(() => {
    return () => {
      cancelAnimation(sheetProgress);
      cancelAnimation(backdropOpacity);
      cancelAnimation(keyboardOffset);
    };
  }, [sheetProgress, backdropOpacity, keyboardOffset]);

  const backdropOverlayStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, backdropOpacity.value)),
  }));

  const positionerKeyboardStyle = useAnimatedStyle(() => ({
    paddingBottom: keyboardOffset.value,
  }));

  const sheetAnimatorStyle = useAnimatedStyle(() => {
    const p = sheetProgress.value;
    const clamped = Math.min(1, Math.max(0, p));
    return {
      opacity: Math.min(1, Math.max(0, p * 1.4)),
      transform: [
        { translateY: (1 - p) * SHEET_GLIDE_OFFSET_PX },
        { scale: 0.975 + 0.025 * clamped },
      ],
    };
  });

  if (!visible && !keepMounted) {
    return null;
  }

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={handleClose}
    >
      <View style={styles.root} pointerEvents={visible ? 'auto' : 'none'}>
        <Reanimated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.backdrop, backdropOverlayStyle]}
        />
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          disabled={!visible}
          accessibilityLabel={backdropAccessibilityLabel}
        />
        <Reanimated.View
          pointerEvents="box-none"
          style={[
            styles.positioner,
            { paddingTop: Math.max(insets.top, 16) },
            positionerKeyboardStyle,
          ]}
        >
          <Reanimated.View style={[styles.animator, sheetAnimatorStyle]}>
            <View
              style={[
                styles.inner,
                sheetStyle,
                { paddingBottom: Math.max(insets.bottom, 12) },
              ]}
            >
              {children}
            </View>
          </Reanimated.View>
        </Reanimated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  positioner: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 0,
    paddingBottom: 0,
  },
  animator: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '88%',
    flexShrink: 1,
  },
  inner: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
  },
});
