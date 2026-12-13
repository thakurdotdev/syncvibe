import Feather from '@expo/vector-icons/Feather';
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, type TextInput, View } from 'react-native';
import { KeyboardAvoidingView, useKeyboardState } from 'react-native-keyboard-controller';
import type { SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Input } from '@/components/ui/input';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import type { useAssistant } from '@/lib/assistant/useAssistant';
import { typography } from '@/theme/typography';
import { Halo } from './Halo';

export function RequestComposer({
  assistant,
  agent,
  level,
}: {
  assistant: ReturnType<typeof useAssistant>;
  agent: boolean;
  level: SharedValue<number>;
}) {
  const { colors } = useTheme();
  const input = useRef<TextInput>(null);
  // The keyboard button opens this view. Wait for the native field to mount.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const { bottom } = useSafeAreaInsets();
  const keyboard = useKeyboardState((state) => state.isVisible);
  const { text, edit, submit, busy, error } = assistant;
  const canSubmit = !!text.trim() && !busy;
  const suggestions: { icon: keyof typeof Feather.glyphMap; text: string }[] = [
    { icon: 'music', text: 'Play romantic Hindi songs' },
    agent
      ? { icon: 'users', text: 'Start a room called Late Night' }
      : { icon: 'headphones', text: 'Play my recommendations' },
    { icon: 'moon', text: 'Set a sleep timer for 30 minutes' },
  ];

  return (
    <KeyboardAvoidingView behavior='padding' automaticOffset style={styles.flex}>
      <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          {!keyboard && (
            <Halo
              compact
              mode='idle'
              active={assistant.visible}
              level={level}
              label='Start listening'
              onPress={assistant.speak}
            />
          )}
          <Text
            accessibilityRole='header'
            style={[typography.displayLg, styles.title, { color: colors.foreground }]}
          >
            How can I help?
          </Text>
        </View>
        <View style={styles.suggestions}>
          {suggestions.map((item) => (
            <PressableScale
              key={item.text}
              accessibilityRole='button'
              accessibilityLabel={item.text}
              accessibilityHint='Fill the request field'
              disabled={busy}
              style={styles.example}
              onPress={() => {
                edit(item.text);
                input.current?.focus();
              }}
            >
              <View style={[styles.icon, { backgroundColor: colors.card }]}>
                <Feather name={item.icon} size={17} color={colors.foreground} />
              </View>
              <Text style={[styles.flex, typography.bodyMd, { color: colors.foreground }]}>
                {item.text}
              </Text>
              <Feather name='arrow-down-left' size={16} color={colors.mutedForeground} />
            </PressableScale>
          ))}
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: keyboard ? 10 : Math.max(bottom, 12) }]}>
        {!!error && (
          <Text accessibilityLiveRegion='polite' style={{ color: colors.destructive }}>
            {error}
          </Text>
        )}
        <View
          style={[styles.composer, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Input
            ref={input}
            multiline
            variant='ghost'
            containerStyle={styles.flex}
            inputStyle={styles.input}
            accessibilityLabel='Ask SyncVibe'
            placeholder='Ask SyncVibe…'
            maxLength={300}
            value={text}
            onChangeText={edit}
            editable={!busy}
            returnKeyType='send'
            submitBehavior='submit'
            onSubmitEditing={() => {
              if (canSubmit) submit();
            }}
          />
          <PressableScale
            accessibilityRole='button'
            accessibilityLabel='Send request'
            accessibilityState={{ disabled: !canSubmit }}
            disabled={!canSubmit}
            onPress={submit}
            style={[styles.send, { backgroundColor: canSubmit ? colors.primary : colors.raised }]}
          >
            <Feather
              name='arrow-up'
              size={21}
              color={canSubmit ? colors.primaryForeground : colors.mutedForeground}
            />
          </PressableScale>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 14, gap: 24 },
  intro: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  title: { textAlign: 'center' },
  suggestions: { alignSelf: 'center', width: '100%', maxWidth: 520, gap: 4 },
  example: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 5,
  },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  footer: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 556,
    paddingHorizontal: 16,
    paddingTop: 6,
    gap: 8,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 29,
  },
  input: {
    fontSize: 16,
    minHeight: 44,
    maxHeight: 128,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 0,
    textAlignVertical: 'center',
  },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
