import { UnifiedBottomDeck } from '@/components/music/UnifiedBottomDeck';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { traceMark } from '@/lib/perfTrace';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useSegments } from 'expo-router';
import { memo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Pushed music pages that keep the bottom deck (mini player + tabs), so moving from a tab
 * into an album, artist or playlist never loses playback controls or navigation.
 * Pages with their own keyboard or full-screen UI (search, chat thread, login, scanner,
 * settings forms) stay deck-free.
 */
const DECK_PAGES = new Set([
  'albums',
  // So bar settings (glass, player card) show their effect while you change them.
  'appearance',
  'artist',
  'browse',
  'playlists',
  'user-playlist',
  'song-history',
]);

/**
 * App-wide host for the bottom deck. It shows on every tab root and on music detail pages;
 * on a detail page it keeps highlighting the tab you came from.
 */
function GlobalBottomDeck() {
  const segments = useSegments() as string[];
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [lastTab, setLastTab] = useState('home');

  const inTabs = segments[0] === '(tabs)';
  const tabSegment = inTabs ? (segments[1] ?? 'home') : null;
  // Profile lives in the tabs folder but isn't in the tab bar: treat it like a pushed page.
  const isTabRoot = tabSegment !== null && tabSegment !== 'profile';
  const activeTab = isTabRoot ? tabSegment : lastTab;

  if (isTabRoot && activeTab !== lastTab) setLastTab(activeTab);
  traceMark('deck-render');
  const eligible = inTabs || DECK_PAGES.has(segments[0] ?? '');
  const keyboardVisible = useKeyboardVisible(eligible);
  // Step aside while typing so the deck never sits on top of a composer or search field.
  const visible = eligible && !keyboardVisible;

  // Once it has shown it stays mounted, hidden when it steps aside. Unmounting it built the
  // whole deck again (orb, rings, tabs, gestures) each time the keyboard closed and on every
  // way back from a chat, in the same frame as the screen coming back: it held that screen up.
  // Signing out lets it go, so nothing of it runs without an account.
  const { user } = useUser();
  const signedIn = Boolean(user?.userid);
  const [kept, setKept] = useState(false);
  if (visible && signedIn && !kept) setKept(true);
  if (!signedIn && kept) setKept(false);
  if (!kept && !visible) return null;

  return (
    <View
      collapsable={false}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!visible}
      pointerEvents={visible ? 'box-none' : 'none'}
      style={[styles.host, !visible && styles.hidden]}
    >
      <UnifiedBottomDeck colors={colors} insets={insets} activeSegment={activeTab} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Below the full-screen player (zIndex 999) so it always covers the deck.
  host: { ...StyleSheet.absoluteFill, zIndex: 50 },
  // Keep the native layout and orb measurements intact across keyboard transitions.
  hidden: { opacity: 0 },
});

export default memo(GlobalBottomDeck);
