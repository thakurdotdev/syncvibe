import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useToast } from '@/context/ToastContext';
import { router } from 'expo-router';
import { UserIcon, AtSignIcon } from '@/components/ui/icons';
import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StackHeader } from '@/components/ui/AppHeader';
import { SettingsGroup } from '@/components/profile/SettingsGroup';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export default function EditProfileScreen() {
  const { user, updateUser } = useUser();
  const { colors } = useTheme();
  const { toast } = useToast();
  const insets = useSafeAreaInsets();

  const [name, setName] = useState(user?.name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [isSaving, setIsSaving] = useState(false);

  const unchanged =
    name === (user?.name || '') && username === (user?.username || '') && bio === (user?.bio || '');

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);

    try {
      await updateUser({ name, username, bio });
      toast('Profile updated', { type: 'success' });
      router.back();
    } catch (error) {
      console.error('Error updating profile:', error);
      toast("Couldn't update your profile. Try again.", { type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Edit profile' />
      {/* Scrolls the field you're typing in above the keyboard (edge-to-edge Android doesn't
          resize the window for it). */}
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps='handled'
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 24 },
        ]}
      >
        <SettingsGroup title='About you'>
          <View style={styles.fields}>
            <Input
              labelText='Name'
              value={name}
              onChangeText={setName}
              placeholder='Your name'
              leftIcon={<UserIcon size={18} color={colors.mutedForeground} />}
              variant='filled'
              autoComplete='name'
              returnKeyType='next'
              editable={!isSaving}
            />
            <Input
              labelText='Username'
              value={username}
              onChangeText={setUsername}
              placeholder='Choose a username'
              leftIcon={<AtSignIcon size={18} color={colors.mutedForeground} />}
              variant='filled'
              autoCapitalize='none'
              autoCorrect={false}
              autoComplete='username'
              editable={!isSaving}
            />
          </View>
        </SettingsGroup>

        <SettingsGroup title='Bio'>
          <View style={styles.fields}>
            <Input
              value={bio}
              onChangeText={setBio}
              placeholder='What you listen to, what you love about music…'
              variant='filled'
              multiline
              editable={!isSaving}
              inputStyle={styles.multilineInput}
            />
          </View>
        </SettingsGroup>

        <View style={styles.fields}>
          <Button
            onPress={handleSave}
            variant='default'
            size='lg'
            isLoading={isSaving}
            disabled={isSaving || unchanged}
          >
            Save changes
          </Button>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingTop: 8, gap: 28 },
  fields: { paddingHorizontal: 20, paddingTop: 8, gap: 16 },
  multilineInput: {
    minHeight: 120,
    textAlignVertical: 'top',
    paddingTop: 12,
  },
});
