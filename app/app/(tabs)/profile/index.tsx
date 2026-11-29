import DeveloperProfileModal from '@/components/DeveloperProfileModal';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { ProfileIdentity } from '@/components/profile/ProfileIdentity';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { UpdateCard } from '@/components/profile/UpdateCard';
import { StackHeader } from '@/components/ui/AppHeader';
import { ConfirmSheet } from '@/components/ui/ConfirmSheet';
import { CURRENT_APP_VERSION, useAppUpdateStore } from '@/stores/appUpdateStore';
import { useTheme } from '@/context/ThemeContext';
import type { ThemeChoice } from '@/theme/color';
import { useUser } from '@/context/UserContext';
import { hasStoredSession } from '@/lib/auth-client';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

const THEME_NAMES: Record<ThemeChoice, string> = {
  mono: 'Mono',
  ember: 'Ember',
  aubergine: 'Aubergine',
  material: 'Material You',
};
const SCHEME_NAMES: Record<string, string> = { system: 'System', light: 'Light', dark: 'Dark' };

/**
 * Profile and settings. Reached from the avatar in every tab header (it's no longer a tab),
 * so it uses the pushed-page header with a back button.
 */
export default function ProfileScreen() {
  const { user, logout, getProfile, loading } = useUser();
  const { colors, themePreference, palette } = useTheme();
  const isUpdateAvailable = useAppUpdateStore((s) => s.isUpdateAvailable);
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

  // Signed out only for a moment: the auth gate sends you to sign in.
  if (loading || !user) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <StackHeader title='Profile' />
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Profile' />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: DECK_CLEARANCE }]}
      >
        <ProfileIdentity
          user={user}
          onChangePhoto={() => router.push('/update-profile-picture')}
          onEdit={() => router.push('/edit-profile')}
        />

        {isUpdateAvailable && (
          <View style={styles.update}>
            <UpdateCard />
          </View>
        )}

        <SettingsGroup title='Settings'>
          <SettingsRow
            icon='sun'
            label='Appearance'
            detail={`${THEME_NAMES[palette]} · ${SCHEME_NAMES[themePreference] ?? 'System'}`}
            onPress={() => router.push('/appearance')}
          />
          <SettingsRow
            icon='shield'
            label='Security'
            detail='Passkeys and two-factor'
            onPress={() => router.push('/security')}
          />
          <SettingsRow
            icon='globe'
            label='Music languages'
            onPress={() => router.push('/music-language')}
          />
          <SettingsRow
            icon='mic'
            label='Music taste'
            detail='Favourite artists and sharing'
            onPress={() => router.push('/music-taste')}
          />
          <SettingsRow icon='heart' label='Liked songs' onPress={() => router.push('/liked')} />
          <SettingsRow
            icon='bar-chart-2'
            label='Your week in music'
            onPress={() => router.push('/recap')}
          />
          <SettingsRow
            icon='clock'
            label='Listening history'
            onPress={() => router.push('/song-history')}
          />
        </SettingsGroup>

        <SettingsGroup title='About'>
          <SettingsRow
            icon='code'
            label='Meet the developer'
            onPress={() => setShowDeveloper(true)}
          />
        </SettingsGroup>

        <View>
          <SettingsRow icon='log-out' label='Log out' destructive onPress={confirmLogout} />
          <Text style={[styles.version, { color: colors.mutedForeground }]}>
            SyncVibe {CURRENT_APP_VERSION}
          </Text>
        </View>
      </ScrollView>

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
  content: { paddingTop: 8, gap: 28 },
  update: { paddingHorizontal: 16 },
  version: { fontSize: 12.5, fontVariant: ['tabular-nums'], paddingHorizontal: 20, marginTop: 8 },
});
