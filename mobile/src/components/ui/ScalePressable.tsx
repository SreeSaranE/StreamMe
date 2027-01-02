import { useCallback, useEffect, type ReactNode } from 'react';
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Reanimated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useReduceMotion } from '@/hooks/useReduceMotion';

const PRESS_SPRING = {
  damping: 20,
  stiffness: 360,
  mass: 0.7,
} as const;

export interface ScalePressableProps extends Omit<PressableProps, 'style' | 'children'> {
  pressedScale?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export function ScalePressable({
  pressedScale = 0.97,
  style,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: ScalePressableProps) {
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  useEffect(() => {
    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [scale, opacity]);

  const handlePressIn = useCallback(
    (e: GestureResponderEvent) => {
      if (reduceMotion) {
        opacity.value = 0.85;
      } else {
        scale.value = withSpring(pressedScale, PRESS_SPRING);
        opacity.value = withSpring(0.88, PRESS_SPRING);
      }
      onPressIn?.(e);
    },
    [reduceMotion, pressedScale, scale, opacity, onPressIn],
  );

  const handlePressOut = useCallback(
    (e: GestureResponderEvent) => {
      if (reduceMotion) {
        opacity.value = 1;
      } else {
        scale.value = withSpring(1, PRESS_SPRING);
        opacity.value = withSpring(1, PRESS_SPRING);
      }
      onPressOut?.(e);
    },
    [reduceMotion, scale, opacity, onPressOut],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  return (
    <Pressable {...rest} onPressIn={handlePressIn} onPressOut={handlePressOut}>
      <Reanimated.View style={[style, animatedStyle]}>{children}</Reanimated.View>
    </Pressable>
  );
}
