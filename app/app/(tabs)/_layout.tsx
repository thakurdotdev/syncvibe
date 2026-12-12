import { TAB_BAR_HEIGHT } from '@/components/music/UnifiedBottomDeck';
import { TabHeaderHost } from '@/components/shell/TabHeaderHost';
import { Aura } from '@/components/shell/Aura';
import { useTheme } from '@/context/ThemeContext';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { Tabs, useSegments } from 'expo-router';
import { StyleSheet, View } from 'react-native';

export { TAB_BAR_HEIGHT };

export default function TabLayout() {
  const { colors } = useTheme();
  const segments = useSegments() as string[];
  const inRoom = useGroupSessionStore((s) => Boolean(s.currentGroup));
  const tab = segments[0] === '(tabs)' ? (segments[1] ?? 'home') : null;
  // Profile has its own background, and a room's screen its own artwork.
  const auraHidden = tab === 'profile' || (tab === 'group-music' && inRoom);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Behind every tab, mounted once: the tabs' scenes and roots are clear so it shows. */}
      <Aura hidden={auraHidden} />
      <TabHeaderHost>
        <Tabs
          tabBar={() => null}
          // Back from Profile (reached via the header avatar) returns to the tab you came from.
          backBehavior='history'
          screenOptions={{
            headerShown: false,
            lazy: true,
            animation: 'none',
            freezeOnBlur: true,
            sceneStyle: { backgroundColor: 'transparent' },
            tabBarStyle: { display: 'none' },
          }}
        >
          <Tabs.Screen name='home/index' options={{ title: 'Home' }} />
          <Tabs.Screen name='group-music/index' options={{ title: 'Group Music' }} />
          <Tabs.Screen name='playlist/index' options={{ title: 'Playlist' }} />
          <Tabs.Screen name='chat/index' options={{ title: 'Message' }} />
          <Tabs.Screen name='profile/index' options={{ title: 'Profile' }} />
        </Tabs>
      </TabHeaderHost>

      {/* The bottom deck is rendered app-wide by components/shell/GlobalBottomDeck. */}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
