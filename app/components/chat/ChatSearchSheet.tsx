import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { MIN_SEARCH_LENGTH, searchConversation } from '@/lib/chat';

import { useTheme } from '@/context/ThemeContext';
import type { ChatMessage } from '@/stores/chatStore';
import { Text, TextInput, Pressable, StyleSheet } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Animated, { FadeInRight, FadeOutRight, useReducedMotion } from 'react-native-reanimated';
export default function ChatSearchHeader({
  conversationId,
  onClose,
  onMatch,
}: {
  conversationId: number | null;
  onClose: () => void;
  onMatch: (query: string, id: number | null) => void;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  const [value, change] = useState('');
  const [page, setPage] = useState(0);
  const [retry, refresh] = useState(0);
  const [results, setResults] = useState<ChatMessage[] | null | false>(null);
  const query = value.trim().replace(/\s+/g, ' ');
  const active = query.length >= MIN_SEARCH_LENGTH;
  const count = results ? results.length : 0;
  const selected = results ? results[page] : undefined;
  const pick = useEffectEvent(onMatch);
  useEffect(() => {
    if (!active || !conversationId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchConversation(conversationId, query, controller.signal)
        .then((rows) => {
          if (!controller.signal.aborted) setResults(rows);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, active, conversationId, retry]);
  useEffect(() => {
    pick(query, selected?.id ?? null);
  }, [query, selected]);
  function update(text: string) {
    if (text.trim().replace(/\s+/g, ' ') !== query) {
      setPage(0);
      setResults(null);
    }
    change(text);
  }
  const next = (delta: number) => {
    // A single match still needs a fresh jump after manual scrolling.
    if (count === 1 && selected) return onMatch(query, selected.id);
    if (count) setPage((p) => (p + delta + count) % count);
  };
  const status = !active
    ? ''
    : results === false
      ? 'Retry'
      : !results
        ? 'Searching…'
        : count
          ? page + 1 + ' / ' + count + (count === 50 ? '+' : '')
          : 'No matches';
  function again() {
    setResults(null);
    refresh((n) => n + 1);
  }

  return (
    <Animated.View
      entering={reduced ? undefined : FadeInRight.duration(180)}
      exiting={reduced ? undefined : FadeOutRight.duration(150)}
      style={{
        height: 56,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 6,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: colors.border,
      }}
    >
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={update}
        onSubmitEditing={() => next(1)}
        submitBehavior='submit'
        returnKeyType='search'
        placeholder='Search chat'
        accessibilityLabel='Search this chat'
        placeholderTextColor={colors.mutedForeground}
        style={{
          flex: 1,
          minWidth: 0,
          color: colors.foreground,
          fontSize: 16,
          paddingHorizontal: 8,
        }}
      />
      <Text
        accessibilityLiveRegion='polite'
        accessibilityRole={results === false ? 'button' : undefined}
        onPress={results === false ? again : undefined}
        style={{ color: colors.mutedForeground, fontSize: 12 }}
      >
        {status}
      </Text>
      {(['chevron-up', 'chevron-down', 'x'] as const).map((icon, i) => (
        <Pressable
          key={icon}
          disabled={i !== 2 && !count}
          accessibilityRole='button'
          accessibilityLabel={['Older match', 'Newer match', 'Close search'][i]}
          onPress={() => (i === 2 ? onClose() : next(i ? -1 : 1))}
          style={{
            height: 44,
            width: 44,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: i === 2 || count ? 1 : 0.35,
          }}
        >
          <Feather name={icon} size={20} color={colors.foreground} />
        </Pressable>
      ))}
    </Animated.View>
  );
}
