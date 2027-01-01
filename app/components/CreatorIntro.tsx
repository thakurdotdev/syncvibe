import { useMountedSheets } from './SwipeableModal';
import { CreatorIcon } from './CreatorIcon';
import { useEffect, useState } from 'react';
import {
  AppState,
  useWindowDimensions,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Animated, { FadeInDown } from 'react-native-reanimated';
import Feather from '@expo/vector-icons/Feather';
import { useFullPlayerOpen } from '@/stores/playerStore';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useTheme } from '@/context/ThemeContext';
import { recordCreator } from '@/lib/creator';
import { AVATAR, LINKS } from './DeveloperProfileModal';
import { CachedImage } from './ui/CachedImage';
import { TAB_BAR_HEIGHT } from './music/UnifiedBottomDeck';

const canDisplayIntro = () =>
  AppState.currentState === 'active' && useMountedSheets.getState() === 0;

export default function CreatorIntro({ userid }: { userid: number }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const compact = width < 360;
  const insets = useSafeAreaInsets();
  const segments = useSegments() as string[];
  const keyboard = useKeyboardVisible();
  const player = useFullPlayerOpen((s) => s.open);
  const sheets = useMountedSheets();
  const eligible =
    sheets === 0 && segments[0] === '(tabs)' && segments[1] === 'home' && !keyboard && !player;
  const [shown, show] = useState(false);
  useEffect(() => {
    if (shown) return;
    const key = 'creator-intro:' + userid;
    let elapsed = 0,
      last = Date.now(),
      ready = false,
      pending = false,
      disposed = false;
    const save = () => {
      if (ready) void AsyncStorage.setItem(key, String(elapsed)).catch(() => {});
    };
    const state = AppState.addEventListener('change', () => {
      last = Date.now();
      save();
    });
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = async () => {
      const now = Date.now();
      if (AppState.currentState === 'active') elapsed += Math.min(now - last, 2000);
      last = now;
      if (elapsed < 300000 || pending || !eligible || !canDisplayIntro()) return;
      pending = true;
      const requested = Date.now();
      const first = await recordCreator('reserve');
      if (disposed) return;
      if (first === false) {
        elapsed = -1;
        save();
        clearInterval(timer);
        return;
      }
      if (first === null || !canDisplayIntro() || Date.now() - requested > 20000) {
        elapsed = 240000;
        pending = false;
        return;
      }
      show(true);
    };
    void AsyncStorage.getItem(key)
      .then((value) => {
        if (disposed) return;
        elapsed = Number(value) || 0;
        if (elapsed < 0) return;
        ready = true;
        timer = setInterval(tick, 1000);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      clearInterval(timer);
      state.remove();
      save();
    };
  }, [userid, eligible, shown]);
  if (shown && !eligible) show(false);
  useEffect(() => {
    if (!shown || !eligible) return;
    // Wait for the entry animation before counting the impression.
    const confirm = setTimeout(() => {
      if (canDisplayIntro()) void recordCreator('impression');
      else show(false);
    }, 250);
    const timer = setTimeout(() => show(false), 15000);
    return () => {
      clearTimeout(confirm);
      clearTimeout(timer);
    };
  }, [shown, eligible]);
  if (!shown || !eligible) return null;
  const open = (url: string) => void Linking.openURL(url).catch(() => {});
  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      style={[
        styles.card,
        {
          width: Math.min(width - 24, 352),
          bottom: insets.bottom + TAB_BAR_HEIGHT,
          backgroundColor: colors.card,
          borderColor: colors.hairline,
        },
      ]}
    >
      <View style={styles.row}>
        <CachedImage source={{ uri: AVATAR }} style={styles.avatar} />
        <View style={styles.fill}>
          <Text style={[styles.name, { color: colors.foreground }]}>Hi, I’m Pankaj Thakur</Text>
          <Text style={{ fontSize: 12, lineHeight: 16, color: colors.mutedForeground }}>
            Founder of SyncVibe
          </Text>
        </View>
        <Pressable
          accessibilityRole='button'
          accessibilityLabel='Dismiss introduction'
          style={styles.icon}
          onPress={() => {
            show(false);
            void recordCreator('dismissal');
          }}
        >
          <Feather name='x' size={16} color={colors.foreground} />
        </Pressable>
      </View>
      <Text style={[styles.copy, { color: colors.mutedForeground }]}>
        I built SyncVibe so friends can listen together from anywhere. Follow along to see what I’m
        building next.
      </Text>
      <View style={[styles.row, { gap: compact ? 0 : 4 }]}>
        <Pressable
          accessibilityRole='link'
          style={[styles.button, { backgroundColor: colors.primary }]}
          onPress={() => {
            void recordCreator('portfolio');
            open('https://thakur.dev');
          }}
        >
          <Text style={{ color: colors.primaryForeground, fontWeight: '500', lineHeight: 20 }}>
            Portfolio
          </Text>
          <Feather name='arrow-up-right' size={16} color={colors.primaryForeground} />
        </Pressable>
        {LINKS.map((link) => (
          <Pressable
            key={link.name}
            style={[styles.icon, compact && { width: 36 }]}
            accessibilityRole='link'
            accessibilityLabel={link.name}
            onPress={() => open(link.url)}
          >
            <CreatorIcon name={link.name} color={colors.foreground} />
          </Pressable>
        ))}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    right: 12,

    zIndex: 51,
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
    elevation: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1 },
  avatar: { width: 44, height: 44, borderRadius: 22, marginRight: 12 },
  name: { fontWeight: '600', fontSize: 16, lineHeight: 24 },
  copy: { lineHeight: 20, marginVertical: 12 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 24,
    marginRight: 'auto',
  },
});
