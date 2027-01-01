import { useState, type ReactNode } from 'react';
import { Pressable, Text, View, StyleSheet } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/button';
import { StackHeader } from '@/components/ui/AppHeader';
import { CachedImage } from '@/components/ui/CachedImage';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { colorPalettes } from '@/theme/color';
import { ProfileCard } from './ProfileIdentity';
import type { ProfileStyle, Cover } from './CreatorSettings';

export function EditorPage({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StackHeader title={title} />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps='handled'
        contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: bottom + 40 }}
      >
        {children}
      </KeyboardAwareScrollView>
    </View>
  );
}
export function Preview({ style }: { style: ProfileStyle }) {
  const { user } = useUser();
  const { theme, colors } = useTheme();
  const [scheme, setScheme] = useState(theme);
  if (!user) return null;
  const next = scheme === 'dark' ? 'light' : 'dark';
  return (
    <View>
      <ProfileCard
        user={user}
        data={style}
        colors={scheme === theme ? colors : colorPalettes.mono[scheme]}
      />
      <Button
        size='sm'
        variant='ghost'
        title={next === 'light' ? 'Light preview' : 'Dark preview'}
        onPress={() => setScheme(next)}
      />
    </View>
  );
}
export function Choices({
  label,
  values,
  value,
  onChange,
  disabled = false,
}: {
  disabled?: boolean;
  label: string;
  values: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text style={[styles.heading, { color: colors.foreground }]}>{label}</Text>
      <View style={styles.wrap}>
        {values.map((v) => (
          <Button
            disabled={disabled}
            key={v}
            accessibilityState={{ selected: value === v }}
            variant={value === v ? 'default' : 'outline'}
            size='sm'
            title={v || 'None'}
            onPress={() => onChange(v)}
          />
        ))}
      </View>
    </View>
  );
}
export function Covers({
  themes,
  value,
  onChange,
  disabled = false,
}: {
  disabled?: boolean;
  themes: Cover[];
  value: string;
  onChange: (theme: Cover) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <Text style={[styles.heading, { color: colors.foreground }]}>Cover artwork</Text>
      <View style={[styles.wrap, { justifyContent: 'space-between' }]}>
        {themes.map((t) => (
          <Pressable
            disabled={disabled}
            accessibilityRole='button'
            accessibilityState={{ selected: t.id === value }}
            key={t.id}
            style={{ width: '48%', gap: 4 }}
            onPress={() => onChange(t)}
          >
            <View
              style={{
                padding: 2,
                borderRadius: 14,
                borderWidth: 2,
                borderColor: t.id === value ? colors.foreground : colors.background,
              }}
            >
              <CachedImage source={{ uri: t.image }} style={styles.art} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text
                numberOfLines={1}
                style={{ flexShrink: 1, color: colors.foreground, fontWeight: '600' }}
              >
                {t.name}
              </Text>
              {t.premium && (
                <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>Pro</Text>
              )}
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
export const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: '700' },
  wrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  art: { width: '100%', aspectRatio: 2.35, borderRadius: 10 },
});
