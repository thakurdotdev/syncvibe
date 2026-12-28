import { libraryOrigin, roomOrigin } from '@/lib/assistant/motion';
import { measureRect } from '@/lib/playerMorph';
import GlassSurface from '@/components/shell/GlassSurface';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { BUTTON_PRESS_SCALE, EASE_IN_OUT } from '@/lib/motion';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentType,
  type RefObject,
} from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cubicBezier,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { PILL_HEIGHT } from './constants';

type Colors = ReturnType<typeof useTheme>['colors'];
type TabIcon = ComponentType<{ color: string; filled?: boolean; knock?: string }>;
export type DeckTab = { name: string; label: string; Icon: TabIcon; onPress: () => void };
/** Blends two `#RRGGBB` colours: `amount` 0 is `from`, 1 is `to`. */
const mixHex = (from: string, to: string, amount: number) => {
  const a = parseInt(from.slice(1, 7), 16);
  const b = parseInt(to.slice(1, 7), 16);
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount);
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`;
};
/** How much of the accent tints the selected tab: a touch more on dark, where it reads softer. */
const TAB_TINT = { light: 0.14, dark: 0.22 };
/**
 * Switching tabs: Emil Kowalski's segmented-indicator recipe. Every tab is the same width; only the
 * pill moves (translateX, 220ms ease-in-out, because it travels across the bar), and each icon
 * cross-fades between its outline and filled form on the same clock, so it's never dark on glass
 * mid-way. A fast second tap retargets from where the pill is. Reduce Motion makes it a jump.
 */
const TAB_MOVE = { duration: 220, easing: EASE_IN_OUT, reduceMotion: ReduceMotion.System } as const;
const TAB_ICON_FADE = {
  transitionProperty: 'opacity',
  transitionDuration: 220,
  transitionTimingFunction: cubicBezier(0.77, 0, 0.175, 1),
} as const;

type TabButtonProps = {
  name: string;
  isFocused: boolean;
  onPress: () => void;
  label: string;
  Icon: TabIcon;
  colors: Colors;
  /** The selected tab's pill: the bar's colour tinted with the accent. */
  pillColor: string;
  live?: boolean;
  /** Unread count shown as a pill on the icon. */
  badge?: number;
  onTabLayout: (name: string, x: number, width: number) => void;
};

const TabButton = memo(function TabButton({
  name,
  isFocused,
  onPress,
  label,
  Icon,
  colors,
  pillColor,
  live,
  badge = 0,
  onTabLayout,
}: TabButtonProps) {
  const target = useRef<View>(null);
  return (
    // Same width selected or not, so nothing re-lays-out when you switch: the bar's pill moves.
    <View
      ref={target}
      collapsable={false}
      style={styles.tab}
      onLayout={(e: LayoutChangeEvent) => {
        onTabLayout(name, e.nativeEvent.layout.x, e.nativeEvent.layout.width);
        const origin =
          name === 'playlist' ? libraryOrigin : name === 'group-music' ? roomOrigin : null;
        if (origin) void measureRect(target.current, 20).then((rect) => origin.set(rect));
      }}
    >
      <PressableScale
        onPress={onPress}
        scaleTo={BUTTON_PRESS_SCALE}
        style={styles.tabPress}
        accessibilityRole='tab'
        accessibilityLabel={badge > 0 ? `${label}, ${badge} unread` : label}
        accessibilityState={{ selected: isFocused }}
      >
        <View style={styles.tabIcon}>
          <Animated.View style={[TAB_ICON_FADE, { opacity: isFocused ? 0 : 1 }]}>
            <Icon color={colors.mutedForeground} />
          </Animated.View>
          <Animated.View style={[styles.tabIconOn, TAB_ICON_FADE, { opacity: isFocused ? 1 : 0 }]}>
            <Icon color={colors.primary} filled knock={pillColor} />
          </Animated.View>
          {live && <View style={[styles.liveDot, { backgroundColor: colors.live }]} />}
          {badge > 0 ? (
            <View style={[styles.badge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>
                {badge > 99 ? '99+' : badge}
              </Text>
            </View>
          ) : null}
        </View>
      </PressableScale>
    </View>
  );
});

export function DeckTabs({
  activeSegment,
  items,
  liveTab,
  badges,
  blurTarget,
}: {
  activeSegment: string;
  items: DeckTab[];

  liveTab?: string;
  badges?: Record<string, number>;
  blurTarget?: RefObject<View | null>;
}) {
  const { colors, theme } = useTheme();
  const tabPillColor = useMemo(
    () => mixHex(colors.card, colors.primary, TAB_TINT[theme === 'dark' ? 'dark' : 'light']),
    [colors.card, colors.primary, theme]
  );

  // The selected-tab pill: measured from each tab's onLayout (once, not per frame), then slid with
  // translateX. Width follows too (absolute, no children, so it's safe) for a resize or rotation.
  const tabLayouts = useRef<Record<string, { x: number; width: number }>>({});
  const pillX = useSharedValue(0);
  const pillW = useSharedValue(0);
  const placed = useRef(false);
  const movePill = useCallback(
    (x: number, width: number) => {
      if (!placed.current) {
        pillX.set(x);
        pillW.set(width);
        placed.current = true;
        return;
      }
      pillX.set(withTiming(x, TAB_MOVE));
      pillW.set(withTiming(width, TAB_MOVE));
    },
    [pillX, pillW]
  );
  const activeRef = useRef(activeSegment);
  useLayoutEffect(() => {
    activeRef.current = activeSegment;
  }, [activeSegment]);
  const onTabLayout = useCallback(
    (name: string, x: number, width: number) => {
      tabLayouts.current[name] = { x, width };
      if (name === activeRef.current) movePill(x, width);
    },
    [movePill]
  );
  useEffect(() => {
    const l = tabLayouts.current[activeSegment];
    if (l) movePill(l.x, l.width);
  }, [activeSegment, movePill]);
  const pillStyle = useAnimatedStyle(() => ({
    opacity: pillW.get() > 0 ? 1 : 0,
    transform: [{ translateX: pillX.get() }],
    width: pillW.get(),
  }));

  return (
    <GlassSurface
      blurTarget={blurTarget}
      radius={PILL_HEIGHT / 2}
      style={styles.fill}
      contentStyle={styles.pillInner}
    >
      <Animated.View
        pointerEvents='none'
        style={[styles.tabPill, { backgroundColor: tabPillColor }, pillStyle]}
      />
      {items.map((tab) => (
        <TabButton
          key={tab.name}
          name={tab.name}
          onTabLayout={onTabLayout}
          onPress={tab.onPress}
          label={tab.label}
          Icon={tab.Icon}
          isFocused={activeSegment === tab.name}
          colors={colors}
          pillColor={tabPillColor}
          live={tab.name === liveTab}
          badge={badges?.[tab.name]}
        />
      ))}
    </GlassSurface>
  );
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  pillInner: { flexDirection: 'row', alignItems: 'center', padding: 5, gap: 2 },
  tab: { flex: 1, height: '100%' },
  tabIcon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  tabIconOn: { position: 'absolute' },
  tabPill: { position: 'absolute', left: 0, top: 5, bottom: 5, borderRadius: 999 },
  tabPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  badge: {
    position: 'absolute',
    top: -6,
    left: 14,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 10.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  liveDot: { position: 'absolute', top: -1, right: -2, width: 7, height: 7, borderRadius: 4 },
});
