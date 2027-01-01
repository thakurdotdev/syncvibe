import CreatorSettings from '@/components/profile/CreatorSettings';
import DeveloperProfileModal from '@/components/DeveloperProfileModal';
import { SectionTitle } from '@/components/music/MusicLists';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { ProfileIdentity } from '@/components/profile/ProfileIdentity';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { UpdateCard } from '@/components/profile/UpdateCard';
import { TabHeaderSlot } from '@/components/shell/TabHeaderHost';
import { useTopBarScroll } from '@/components/ui/AppHeader';
import { ConfirmSheet } from '@/components/ui/ConfirmSheet';
import PressableScale from '@/components/ui/PressableScale';
import { TabSafeAreaView } from '@/components/ui/TabSafeAreaView';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { hasStoredSession } from '@/lib/auth-client';
import { LANGUAGES } from '@/lib/languages';
import { BUTTON_PRESS_SCALE } from '@/lib/motion';
import { useTaste } from '@/queries/usePersonal';
import { CURRENT_APP_VERSION, useAppUpdateStore } from '@/stores/appUpdateStore';
import type { ThemeChoice } from '@/theme/color';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { LinearGradient } from 'expo-linear-gradient';
import { CachedImage } from '@/components/ui/CachedImage';
import { personalKeys } from '@/queries/usePersonal';
import { useQuery } from '@tanstack/react-query';
import type { Song } from '@/types/song';
import { mosaicOf } from '@/components/music/detail/format';
import { router, type Href } from 'expo-router';
import { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

const THEME_NAMES: Record<ThemeChoice, string> = {
  mono: 'Mono',
  ember: 'Ember',
  aubergine: 'Aubergine',
  material: 'Material You',
};
const SCHEME_NAMES: Record<string, string> = { system: 'System', light: 'Light', dark: 'Dark' };

/** Your chosen languages, short enough for the end of a row: "Hindi, English +2". */
const languagesValue = (ids: string[] | undefined) => {
  const names = (ids ?? [])
    .map((id) => LANGUAGES.find((language) => language.id === id)?.label)
    .filter((name): name is string => Boolean(name));
  if (names.length <= 2) return names.join(', ') || undefined;
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
};

const openPhoto = () => router.push('/update-profile-picture');
const openEdit = () => router.push('/edit-profile');

const SHELF: {
  label: string;
  icon: keyof typeof Feather.glyphMap;
  href: Href;
  filled?: boolean;
}[] = [
  { label: 'Liked songs', icon: 'heart', href: '/liked', filled: true },
  { label: 'Your week', icon: 'bar-chart-2', href: '/recap' },
  { label: 'History', icon: 'clock', href: '/song-history' },
];

const MusicShelf = memo(function MusicShelf() {
  const { colors } = useTheme();
  // Reuse cached artwork without downloading the whole library for two thumbnails.
  const { data: songs = [] } = useQuery<Song[]>({ queryKey: personalKeys.liked, enabled: false });
  const covers = mosaicOf(songs.slice(0, 2)).slice(0, 2);
  return (
    <View style={styles.shelf}>
      {SHELF.map((item) => (
        <PressableScale
          key={item.label}
          onPress={() => router.push(item.href)}
          scaleTo={BUTTON_PRESS_SCALE}
          accessibilityRole='button'
          accessibilityLabel={item.label}
          style={styles.shelfItem}
        >
          <View style={[styles.cover, { backgroundColor: colors.raised }]}>
            {item.filled && covers.length ? (
              covers.map((uri, i) => (
                <CachedImage
                  key={uri + i}
                  source={{ uri }}
                  style={{
                    position: 'absolute',
                    width: 36,
                    height: 36,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: colors.card,
                    transform: [{ translateX: i ? 4 : -3 }, { rotate: i ? '8deg' : '-9deg' }],
                  }}
                />
              ))
            ) : item.filled ? (
              <>
                <LinearGradient
                  colors={colors.gradients.primary as [string, string, ...string[]]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <Ionicons name='heart' size={22} color={colors.primaryForeground} />
              </>
            ) : (
              <Feather name={item.icon} size={22} color={colors.foreground} />
            )}
          </View>
          <Text style={[styles.shelfLabel, { color: colors.foreground }]} numberOfLines={1}>
            {item.label}
          </Text>
          <Feather name='chevron-right' size={17} color={colors.mutedForeground} />
        </PressableScale>
      ))}
    </View>
  );
});

/**
 * You and your settings. Opened from the avatar in every tab's header, it wears the same header,
 * with a way back where the avatar would be and editing your profile as its one action.
 */
export default function ProfileScreen() {
  const { user, logout, getProfile, loading } = useUser();
  const { colors, themePreference, palette } = useTheme();
  const isUpdateAvailable = useAppUpdateStore((s) => s.isUpdateAvailable);
  const { data: taste } = useTaste();
  const { scrollY, onScroll, listRef, scrollToTop } = useTopBarScroll();
  const [showDeveloper, setShowDeveloper] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  useEffect(() => {
    hasStoredSession().then((signedIn) => {
      if (!user && signedIn) getProfile();
    });
  }, [user, getProfile]);

  const confirmLogout = useCallback(() => setConfirmingLogout(true), []);
  // The auth gate takes you to sign-in.
  const doLogout = useCallback(() => void logout(), [logout]);

  const header = (
    <TabHeaderSlot
      back
      title='Profile'
      scrollY={scrollY}
      onTitlePress={scrollToTop}
      action={{
        icon: <MaterialCommunityIcons name='account-edit' size={22} color={colors.foreground} />,
        label: 'Edit profile',
        onPress: openEdit,
      }}
    />
  );

  // Signed out only for a moment: the auth gate sends you to sign in.
  if (loading || !user) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <TabSafeAreaView edges={['top']} style={styles.root}>
          {header}
          <View style={styles.center}>
            <ActivityIndicator color={colors.primary} />
          </View>
        </TabSafeAreaView>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <TabSafeAreaView edges={['top']} style={styles.root}>
        {header}

        <Animated.ScrollView
          ref={listRef}
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: DECK_CLEARANCE }]}
        >
          <ProfileIdentity user={user} onChangePhoto={openPhoto} />

          {isUpdateAvailable && (
            <View style={styles.update}>
              <UpdateCard />
            </View>
          )}

          <View>
            <SectionTitle title='Your music' />
            <MusicShelf />
          </View>

          <View>
            <SectionTitle title='Settings' />
            <View style={styles.settings}>
              <CreatorSettings userid={user.userid} />

              <SettingsGroup card>
                <SettingsRow
                  icon='sun'
                  label='Appearance'
                  value={`${THEME_NAMES[palette]} · ${SCHEME_NAMES[themePreference] ?? 'System'}`}
                  onPress={() => router.push('/appearance')}
                />
                <SettingsRow
                  icon='globe'
                  label='Languages'
                  value={languagesValue(taste?.languages)}
                  onPress={() => router.push('/music-language')}
                />
                <SettingsRow
                  icon='music'
                  label='Music taste'
                  onPress={() => router.push('/music-taste')}
                />
                <SettingsRow
                  icon='shield'
                  label='Security'
                  onPress={() => router.push('/security')}
                />
              </SettingsGroup>
              {user.adminPermissions?.length ? (
                <SettingsGroup card>
                  <SettingsRow
                    icon='sliders'
                    label='Admin'
                    detail='Users, activity and crash reports'
                    onPress={() => router.push('/admin')}
                  />
                </SettingsGroup>
              ) : null}
              <SettingsGroup card>
                <SettingsRow
                  icon='message-square'
                  label='Send feedback'
                  detailLines={2}
                  detail='Suggest an improvement or report a problem'
                  onPress={() => router.push('/feedback')}
                />
                <SettingsRow
                  icon='code'
                  label='Meet the developer'
                  onPress={() => setShowDeveloper(true)}
                />
              </SettingsGroup>
            </View>
          </View>

          <View style={styles.footer}>
            <PressableScale
              onPress={confirmLogout}
              scaleTo={BUTTON_PRESS_SCALE}
              hitSlop={8}
              accessibilityRole='button'
              accessibilityLabel='Log out'
              style={styles.logout}
            >
              <Feather name='log-out' size={17} color={colors.destructive} />
              <Text style={[styles.logoutText, { color: colors.destructive }]}>Log out</Text>
            </PressableScale>
            <Text style={[styles.version, { color: colors.mutedForeground }]}>
              SyncVibe {CURRENT_APP_VERSION}
            </Text>
          </View>
        </Animated.ScrollView>
      </TabSafeAreaView>

      <DeveloperProfileModal isVisible={showDeveloper} onClose={() => setShowDeveloper(false)} />
      <ConfirmSheet
        isVisible={confirmingLogout}
        onClose={() => setConfirmingLogout(false)}
        onConfirm={doLogout}
        icon='log-out'
        destructive
        title='Log out?'
        description="You'll need to sign in again to use SyncVibe on this phone."
        confirmLabel='Log out'
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingTop: 18, gap: 30 },
  update: { paddingHorizontal: 16 },
  shelf: { gap: 8, paddingHorizontal: 16 },
  shelfItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  cover: {
    width: 46,
    height: 46,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shelfLabel: { flex: 1, fontSize: 15, fontWeight: '600' },
  settings: { gap: 12 },
  footer: { alignItems: 'center', gap: 2, marginTop: -6 },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  logoutText: { fontSize: 15, fontWeight: '600' },
  version: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
