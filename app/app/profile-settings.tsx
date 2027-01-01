import DeveloperProfileModal from '@/components/DeveloperProfileModal';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { ConfirmSheet } from '@/components/ui/ConfirmSheet';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { LANGUAGES } from '@/lib/languages';
import { BUTTON_PRESS_SCALE } from '@/lib/motion';
import { useTaste } from '@/queries/usePersonal';
import type { ThemeChoice } from '@/theme/color';
import Feather from '@expo/vector-icons/Feather';
import { StackHeader } from '@/components/ui/AppHeader';
import { CURRENT_APP_VERSION } from '@/stores/appUpdateStore';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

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

export default function ProfileSettings() {
  const { logout } = useUser();
  const { colors, themePreference, palette } = useTheme();
  const { data: taste } = useTaste();
  const [showDeveloper, setShowDeveloper] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  const confirmLogout = useCallback(() => setConfirmingLogout(true), []);
  // The auth gate takes you to sign-in.
  const doLogout = useCallback(() => void logout(), [logout]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StackHeader title='Settings' />
      <ScrollView
        contentContainerStyle={{ gap: 16, paddingTop: 16, paddingBottom: DECK_CLEARANCE }}
      >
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
          <SettingsRow icon='shield' label='Security' onPress={() => router.push('/security')} />
        </SettingsGroup>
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
