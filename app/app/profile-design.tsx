import { profileDesign } from '@/lib/profileDesign';
import { useState } from 'react';
import { Text, ActivityIndicator } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { router, useNavigation } from 'expo-router';
import { useUser } from '@/context/UserContext';
import { toast } from '@/context/ToastContext';
import { useTheme } from '@/context/ThemeContext';
import { Button } from '@/components/ui/button';
import { api } from '@/utils/hooks/useApi';
import { useFocusedExtras, type Design } from '@/components/profile/CreatorSettings';
import { Choices, Covers, EditorPage, Preview } from '@/components/profile/ThemeEditor';

export default function ProfileDesign() {
  const { user } = useUser();
  return (
    <EditorPage title='Customize profile'>
      {user && <Editor key={user.userid} userid={user.userid} />}
    </EditorPage>
  );
}
function Editor({ userid }: { userid: number }) {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const { data, isError, isFetching, refetch } = useFocusedExtras(userid);
  const [changes, set] = useState<Partial<Design>>({});
  const save = useMutation({
    mutationFn: (patch: Partial<Design>) => api.patch('/api/profile/design', patch),
    onSuccess: async () => {
      await refetch();
    },
    onError: async (error: { response?: { status?: number } }) => {
      const fresh = await refetch();
      if (!navigation.isFocused()) return;
      if (error.response?.status === 403 && !fresh.data?.pro) {
        set((prev) => (prev.theme ? { theme: prev.theme } : {}));
        toast('Pro is no longer active. Choose a free cover and save again.', { type: 'error' });
        return;
      }
      toast('Could not save. Check the selected cover.', { type: 'error' });
    },
  });
  if (!data?.themes)
    return isError || data ? (
      <Button title='Reload covers' onPress={() => void refetch()} />
    ) : (
      <ActivityIndicator color={colors.primary} />
    );
  const style = profileDesign(data, changes);
  const cover = data.themes.find((t) => t.id === style.theme);
  const patch = data.pro ? changes : changes.theme ? { theme: changes.theme } : {};
  const locked = cover?.premium && !data.pro;
  return (
    <>
      <Preview style={{ ...style, pro: data.pro, cover: cover ?? data.cover }} />
      <Covers
        disabled={save.isPending}
        themes={data.themes}
        value={style.theme}
        onChange={(t) => set({ ...changes, theme: t.id })}
      />
      {data.pro ? (
        (['title', 'frame', 'motion'] as const).map((key) => (
          <Choices
            disabled={save.isPending}
            key={key}
            label={
              { title: 'Profile title', frame: 'Avatar frame', motion: 'Photo animation' }[key]
            }
            values={['', ...data.options[key]]}
            value={style[key]}
            onChange={(v) => set({ ...changes, [key]: v })}
          />
        ))
      ) : (
        <Text style={{ color: colors.mutedForeground }}>
          {locked
            ? 'Preview only. This cover requires Pro.'
            : 'Pro adds profile titles, avatar frames and photo animations.'}
        </Text>
      )}
      <Button
        title='Save'
        disabled={!cover || locked || save.isPending || isFetching || !Object.keys(patch).length}
        isLoading={save.isPending}
        onPress={() =>
          save.mutate(patch, {
            onSuccess: () => {
              if (!navigation.isFocused()) return;
              toast('Profile saved', { type: 'success' });
              router.back();
            },
          })
        }
      />
      <Button
        variant='ghost'
        title='Cancel'
        disabled={save.isPending}
        onPress={() => router.back()}
      />
    </>
  );
}
