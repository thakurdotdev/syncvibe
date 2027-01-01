import CreatorSettings from '@/components/profile/CreatorSettings';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { ProfileIdentity } from '@/components/profile/ProfileIdentity';
import { UpdateCard } from '@/components/profile/UpdateCard';
import { TabHeaderSlot } from '@/components/shell/TabHeaderHost';
import { useTopBarScroll } from '@/components/ui/AppHeader';
import { TabSafeAreaView } from '@/components/ui/TabSafeAreaView';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { hasStoredSession } from '@/lib/auth-client';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Animated from 'react-native-reanimated';
import { useAppUpdateStore } from '@/stores/appUpdateStore';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

const openPhoto = () => router.push('/update-profile-picture');
const openEdit = () => router.push('/edit-profile');

export default function ProfileScreen() {
  const { user, getProfile, loading } = useUser();
  const { colors } = useTheme();
  const isUpdateAvailable = useAppUpdateStore((s) => s.isUpdateAvailable);
  const { scrollY, onScroll, listRef, scrollToTop } = useTopBarScroll();
  useEffect(() => {
    hasStoredSession().then((signedIn) => {
      if (!user && signedIn) getProfile();
    });
  }, [user, getProfile]);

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

          <CreatorSettings userid={user.userid} admin={!!user.adminPermissions?.length} />
        </Animated.ScrollView>
      </TabSafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingTop: 12, gap: 12 },
  update: { paddingHorizontal: 16 },
});
