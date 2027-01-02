import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Reanimated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { usePreferences } from '@/context/PreferencesContext';
import { useReduceMotion } from '@/hooks/useReduceMotion';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];
type IoniconName = keyof typeof Ionicons.glyphMap;

const PILL_SPRING = {
  damping: 24,
  stiffness: 320,
  mass: 0.75,
} as const;

const ICON_SPRING = {
  damping: 20,
  stiffness: 360,
  mass: 0.7,
} as const;

const TAB_ICONS: Record<string, { active: IoniconName; inactive: IoniconName }> = {
  index: { active: 'home', inactive: 'home-outline' },
  browse: { active: 'grid', inactive: 'grid-outline' },
  search: { active: 'search', inactive: 'search-outline' },
  mylist: { active: 'heart', inactive: 'heart-outline' },
  settings: { active: 'settings', inactive: 'settings-outline' },
};

interface TabIconItemProps {
  activeName: IoniconName;
  inactiveName: IoniconName;
  focused: boolean;
  label: string;
  activeColor: string;
  inactiveColor: string;
  reduceMotion: boolean;
  onPress: () => void;
  onLongPress: () => void;
}

function TabIconItem({
  activeName,
  inactiveName,
  focused,
  label,
  activeColor,
  inactiveColor,
  reduceMotion,
  onPress,
  onLongPress,
}: TabIconItemProps) {
  const scale = useSharedValue(focused ? 1.06 : 1);

  useEffect(() => {
    cancelAnimation(scale);
    const target = focused ? 1.06 : 1;
    if (reduceMotion) {
      scale.value = target;
      return;
    }
    scale.value = withSpring(target, ICON_SPRING);
  }, [focused, reduceMotion, scale]);

  useEffect(() => {
    return () => {
      cancelAnimation(scale);
    };
  }, [scale]);

  const handlePressIn = useCallback(() => {
    cancelAnimation(scale);
    if (reduceMotion) {
      scale.value = 0.92;
      return;
    }
    scale.value = withSpring(0.9, ICON_SPRING);
  }, [reduceMotion, scale]);

  const handlePressOut = useCallback(() => {
    cancelAnimation(scale);
    const target = focused ? 1.06 : 1;
    if (reduceMotion) {
      scale.value = target;
      return;
    }
    scale.value = withSpring(target, ICON_SPRING);
  }, [focused, reduceMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={styles.tabItem}
    >
      <Reanimated.View style={animatedStyle}>
        <Ionicons
          name={focused ? activeName : inactiveName}
          size={22}
          color={focused ? activeColor : inactiveColor}
        />
      </Reanimated.View>
    </Pressable>
  );
}

function MinimalTabBar({ state, descriptors, emitter, navigateToTab, insets }: TabBarProps) {
  const { colors } = usePreferences();
  const reduceMotion = useReduceMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const hasMeasuredRef = useRef(false);
  const pillX = useSharedValue(0);

  const count = state.routes.length;
  const slotWidth = count > 0 && trackWidth > 0 ? trackWidth / count : 0;
  const pillWidth = slotWidth > 0 ? Math.min(52, Math.max(36, slotWidth - 12)) : 0;
  const targetX = slotWidth > 0 ? state.index * slotWidth + (slotWidth - pillWidth) / 2 : 0;

  useEffect(() => {
    if (slotWidth <= 0) return;
    cancelAnimation(pillX);
    if (!hasMeasuredRef.current || reduceMotion) {
      hasMeasuredRef.current = true;
      pillX.value = targetX;
      return;
    }
    pillX.value = withSpring(targetX, PILL_SPRING);
  }, [targetX, slotWidth, reduceMotion, pillX]);

  useEffect(() => {
    return () => {
      cancelAnimation(pillX);
    };
  }, [pillX]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const nextWidth = e.nativeEvent.layout.width;
    setTrackWidth((prev) => (Math.abs(prev - nextWidth) < 0.5 ? prev : nextWidth));
  }, []);

  const pillAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          paddingBottom: Math.max(insets.bottom, 8),
        },
      ]}
    >
      <View style={styles.track} onLayout={handleLayout}>
        {pillWidth > 0 ? (
          <Reanimated.View
            pointerEvents="none"
            style={[
              styles.activePill,
              { width: pillWidth, backgroundColor: colors.active },
              pillAnimatedStyle,
            ]}
          />
        ) : null}

        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const isFocused = state.index === index;
          const label =
            typeof options.title === 'string'
              ? options.title
              : typeof options.tabBarAccessibilityLabel === 'string'
                ? options.tabBarAccessibilityLabel
                : route.name;
          const icons = TAB_ICONS[route.name] ?? {
            active: 'ellipse',
            inactive: 'ellipse-outline',
          };

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          const onLongPress = () => {
            emitter.emit({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          return (
            <TabIconItem
              key={route.key}
              activeName={icons.active}
              inactiveName={icons.inactive}
              focused={isFocused}
              label={label}
              activeColor={colors.text}
              inactiveColor={colors.muted}
              reduceMotion={reduceMotion}
              onPress={onPress}
              onLongPress={onLongPress}
            />
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { colors } = usePreferences();
  const reduceMotion = useReduceMotion();

  const renderTabBar = useCallback((props: TabBarProps) => <MinimalTabBar {...props} />, []);

  return (
    <Tabs
      tabBar={renderTabBar}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
        animation: reduceMotion ? 'none' : 'fade',
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="browse" options={{ title: 'Browse' }} />
      <Tabs.Screen name="search" options={{ title: 'Search' }} />
      <Tabs.Screen name="mylist" options={{ title: 'My List' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: 1,
    paddingTop: 6,
    paddingHorizontal: 12,
  },
  track: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
  },
  activePill: {
    position: 'absolute',
    left: 0,
    top: 2,
    height: 36,
    borderRadius: 10,
  },
  tabItem: {
    flex: 1,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
