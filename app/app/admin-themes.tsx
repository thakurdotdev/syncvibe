import { useState } from 'react';
import { Text, View, ActivityIndicator, Pressable } from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { coverUpload } from '@/lib/profileDesign';
import { useAdminAccess } from '@/lib/admin';
import { useUser } from '@/context/UserContext';
import { toast } from '@/context/ToastContext';
import { useTheme } from '@/context/ThemeContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CachedImage } from '@/components/ui/CachedImage';
import { api } from '@/utils/hooks/useApi';
import { uploadToCloudinary } from '@/utils/Cloudinary';
import type { Cover } from '@/components/profile/CreatorSettings';
import { Choices, EditorPage, Preview, styles } from '@/components/profile/ThemeEditor';

type Status = 'published' | 'draft' | 'archived';
type Entry = Cover & { status: Status; uses: number; revision: number };
const path = '/api/admin/profile-themes';
export default function AdminThemes() {
  const { user } = useUser();
  const can = useAdminAccess().can('themes.manage');
  const client = useQueryClient();
  const { colors } = useTheme();
  const [filter, filterBy] = useState('All');
  const [draft, set] = useState<Entry | null>(null);
  const [uploading, busy] = useState(false);
  const query = useQuery({
    queryKey: ['themeLibrary', user?.userid],
    enabled: can,
    queryFn: async () => (await api.get<Entry[]>(path)).data,
  });
  const save = useMutation({
    mutationFn: (entry: Entry | Pick<Entry, 'id' | 'revision' | 'status'>) =>
      api.put(path, { ...entry, id: entry.id || undefined }),
    onSuccess: async () => {
      await Promise.all(
        ['themeLibrary', 'extras'].map((key) => client.invalidateQueries({ queryKey: [key] }))
      );
      set(null);
      filterBy('All');
      toast('Theme library updated', { type: 'success' });
    },
    onError: async (e: { response?: { status?: number } }) => {
      if (e.response?.status === 412) {
        await query.refetch();
        set(null);
        toast('This theme changed elsewhere. Review the latest version before editing.', {
          type: 'error',
        });
        return;
      }
      toast(
        e.response?.status === 409 ? 'Keep one free cover published.' : 'Could not save theme',
        { type: 'error' }
      );
    },
  });
  const upload = async () => {
    busy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      const asset = result.assets?.[0];
      if (!asset) return;
      const file = coverUpload(asset);
      if (!file) {
        toast('Choose a JPEG, PNG or WebP cover.', { type: 'error' });
        return;
      }
      const image = await uploadToCloudinary(
        api,
        asset.uri,
        file.fileName,
        file.mimeType,
        'profile'
      );
      if (!/\.(jpe?g|png|webp)$/i.test(image)) {
        toast('Choose a JPEG, PNG or WebP cover.', { type: 'error' });
        return;
      }
      set((prev) => (prev ? { ...prev, image } : null));
    } catch {
      toast('Upload failed. Try a JPEG, PNG or WebP.', { type: 'error' });
    } finally {
      busy(false);
    }
  };
  if (!can) return <Redirect href='/admin' />;
  const list = query.data;
  if (!list?.length)
    return (
      <EditorPage title='Profile themes'>
        {query.isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Button title='Retry' onPress={() => void query.refetch()} />
        )}
      </EditorPage>
    );
  const valid = draft && /^#[0-9a-f]{6}$/i.test(draft.accent);
  const disabled = uploading || save.isPending;
  if (draft)
    return (
      <EditorPage title={draft.id ? 'Edit theme' : 'New theme'}>
        <Preview
          style={{
            theme: draft.id,
            title: '',
            motion: '',
            frame: '',
            pro: true,
            cover: { ...draft, accent: valid ? draft.accent : colors.primary },
          }}
        />
        <Input
          editable={!disabled}
          labelText='Theme name'
          value={draft.name}
          maxLength={36}
          onChangeText={(name) => set({ ...draft, name })}
        />
        <Button
          title='Upload artwork'
          variant='outline'
          disabled={disabled}
          isLoading={uploading}
          onPress={upload}
        />
        <Text style={{ color: colors.mutedForeground }}>Center crop · 940 × 400 recommended</Text>
        <View style={styles.wrap}>
          {Array.from(new Map(list.map((t) => [t.image, t])).values()).map((t) => (
            <Pressable
              key={t.id}
              disabled={disabled}
              accessibilityRole='button'
              accessibilityLabel={'Use artwork from ' + t.name}
              accessibilityState={{ selected: draft.image === t.image }}
              onPress={() => set({ ...draft, image: t.image, accent: t.accent })}
              style={{
                width: '22%',
                borderWidth: 2,
                padding: 2,
                borderRadius: 12,
                borderColor: draft.image === t.image ? colors.foreground : colors.background,
              }}
            >
              <CachedImage source={{ uri: t.image }} style={styles.art} />
            </Pressable>
          ))}
        </View>
        <Choices
          disabled={disabled}
          label='Available to'
          values={['Free', 'Pro']}
          value={draft.premium ? 'Pro' : 'Free'}
          onChange={(v) => set({ ...draft, premium: v === 'Pro' })}
        />
        <Input
          editable={!disabled}
          labelText='Accent color (#RRGGBB)'
          value={draft.accent}
          maxLength={7}
          onChangeText={(accent) => set({ ...draft, accent })}
        />
        <Button
          title={draft.status === 'published' ? 'Save changes' : 'Publish'}
          disabled={disabled || !valid || !draft.name.trim()}
          onPress={() => save.mutate({ ...draft, status: 'published' })}
        />
        {draft.status !== 'published' && (
          <Button
            title='Save draft'
            variant='outline'
            disabled={disabled || !valid || !draft.name.trim()}
            onPress={() => save.mutate({ ...draft, status: 'draft' })}
          />
        )}
        <Button title='Cancel' variant='ghost' disabled={disabled} onPress={() => set(null)} />
      </EditorPage>
    );
  return (
    <EditorPage title='Profile themes'>
      <Button
        title='New theme'
        disabled={disabled}
        onPress={() =>
          set({ ...list[0], id: '', name: '', premium: true, status: 'draft', uses: 0 })
        }
      />
      <Text style={{ color: colors.mutedForeground }}>
        {list.filter((t) => t.status === 'published').length} published ·{' '}
        {list.filter((t) => t.status === 'draft').length} in draft ·{' '}
        {list.filter((t) => t.status === 'archived').length} archived
      </Text>
      <Choices
        label='Visibility'
        values={['All', 'Published', 'Draft', 'Archived']}
        value={filter}
        onChange={filterBy}
      />
      {list
        .filter((t) => filter === 'All' || t.status === filter.toLowerCase())
        .map((t) => (
          <View
            key={t.id}
            style={{ padding: 12, borderRadius: 18, backgroundColor: colors.card, gap: 8 }}
          >
            <CachedImage source={{ uri: t.image }} style={styles.art} />
            <Text style={[styles.heading, { color: colors.foreground }]}>{t.name}</Text>
            <Text style={{ color: colors.mutedForeground }}>
              {t.premium ? 'Pro' : 'Free'} · {t.status} · {t.uses}{' '}
              {t.uses === 1 ? 'selection' : 'selections'}
            </Text>
            <View style={styles.wrap}>
              <Button
                disabled={disabled}
                variant='outline'
                size='sm'
                title='Edit'
                onPress={() => set(t)}
              />
              <Button
                disabled={disabled}
                size='sm'
                variant={t.status === 'published' ? 'outline' : 'default'}
                title={t.status === 'published' ? 'Archive' : 'Publish'}
                onPress={() =>
                  save.mutate({
                    id: t.id,
                    revision: t.revision,
                    status: t.status === 'published' ? 'archived' : 'published',
                  })
                }
              />
            </View>
          </View>
        ))}
    </EditorPage>
  );
}
