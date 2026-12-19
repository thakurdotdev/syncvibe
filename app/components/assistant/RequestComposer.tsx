import Feather from '@expo/vector-icons/Feather';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  type TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView, useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Input } from '@/components/ui/input';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import type { useAssistant } from '@/lib/assistant/useAssistant';
import { typography } from '@/theme/typography';
import { usePlayerSessionStore } from '@/stores/playerSessionStore';

export function RequestComposer({
  assistant,
  agent,
}: {
  assistant: ReturnType<typeof useAssistant>;
  agent: boolean;
}) {
  const { colors } = useTheme();
  const input = useRef<TextInput>(null);
  // Focus after the user switches to typing and the native field has mounted.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const [expanded, setExpanded] = useState(false);
  const { bottom } = useSafeAreaInsets();
  const keyboard = useKeyboardState((state) => state.isVisible);
  const { text, edit, submit, busy, error } = assistant;
  const canSubmit = !!text.trim() && !busy;
  const twoDevices = usePlayerSessionStore(
    (s) => s.live && s.devices.length === 2 && !!s.playback?.itemId
  );
  const suggestions: { icon: keyof typeof Feather.glyphMap; text: string }[] = [
    { icon: 'music', text: 'Play romantic Hindi songs' },
    ...(twoDevices ? [{ icon: 'monitor' as const, text: 'Play on the other device' }] : []),
    { icon: 'list', text: 'Play Sanam Re next' },
    { icon: 'moon', text: 'Night mode for 30 minutes' },
    agent
      ? {
          icon: 'users',
          text: 'Start a Friday Night room, invite Pankaj and Rahul, and play music we all enjoy',
        }
      : { icon: 'headphones', text: 'Play my recommendations' },
    { icon: 'activity', text: 'Gym mode' },
    { icon: 'list', text: 'List my routines' },
  ];

  return (
    <KeyboardAvoidingView behavior='padding' automaticOffset style={styles.flex}>
      <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={styles.content}>
        {assistant.question && (
          <View style={styles.suggestions}>
            <Text style={[typography.bodyMd, { color: colors.foreground }]}>
              {assistant.question}
            </Text>
            <PressableScale
              accessibilityRole='button'
              disabled={busy}
              onPress={assistant.cancelQuestion}
              style={styles.more}
            >
              <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>
                Cancel question
              </Text>
            </PressableScale>
          </View>
        )}
        {!assistant.question && !text.trim() && (
          <View style={styles.suggestions}>
            <Text
              accessibilityRole='header'
              style={[typography.labelSm, styles.title, { color: colors.mutedForeground }]}
            >
              Try asking
            </Text>
            {(expanded ? suggestions : suggestions.slice(0, 3)).map((item) => (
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
            <PressableScale
              accessibilityRole='button'
              accessibilityState={{ expanded }}
              disabled={busy}
              onPress={() => setExpanded((value) => !value)}
              style={styles.more}
            >
              <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>
                {expanded ? 'Show less' : 'More examples'}
              </Text>
              <Feather
                name={expanded ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={colors.mutedForeground}
              />
            </PressableScale>
          </View>
        )}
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
            placeholder={assistant.question ? 'Type your answer…' : 'Ask SyncVibe…'}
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
            accessibilityLabel={busy ? 'Checking request' : 'Send request'}
            accessibilityState={{ disabled: !canSubmit, busy }}
            disabled={!canSubmit}
            onPress={submit}
            style={[styles.send, { backgroundColor: canSubmit ? colors.primary : colors.raised }]}
          >
            {busy ? (
              <ActivityIndicator size='small' color={colors.mutedForeground} />
            ) : (
              <Feather
                name='arrow-up'
                size={21}
                color={canSubmit ? colors.primaryForeground : colors.mutedForeground}
              />
            )}
          </PressableScale>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 14,
    justifyContent: 'flex-end',
  },
  more: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    minHeight: 48,
    alignSelf: 'flex-start',
  },
  title: { marginBottom: 8 },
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
