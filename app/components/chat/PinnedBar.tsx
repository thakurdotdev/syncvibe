import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { ROW_PRESS_SCALE } from '@/lib/motion';
import { previewOf, type ChatMessage } from '@/stores/chatStore';
import { Pin } from '@/components/ui/icons';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/**
 * The pinned messages, one at a time, under the chat's header. Tapping goes to the one shown and
 * moves on to the next, so a few taps walk through all of them. The marks on the left say which
 * one of how many it is.
 */
const PinnedBar = ({
  pins,
  meId,
  onJump,
}: {
  /** The latest pinned first. */
  pins: ChatMessage[];
  meId: number | null;
  onJump: (messageId: number) => void;
}) => {
  const { colors } = useTheme();
  const [index, setIndex] = useState(0);
  if (pins.length === 0) return null;
  const at = index % pins.length;
  const shown = pins[at];

  const press = () => {
    if (shown.id != null) onJump(shown.id);
    setIndex((at + 1) % pins.length);
  };

  return (
    <PressableScale
      onPress={press}
      scaleTo={ROW_PRESS_SCALE}
      accessibilityRole='button'
      accessibilityLabel={`Pinned message${pins.length > 1 ? ` ${at + 1} of ${pins.length}` : ''}: ${previewOf(shown, meId)}`}
      accessibilityHint='Goes to the message'
      style={[styles.bar, { borderBottomColor: colors.border, backgroundColor: colors.background }]}
    >
      {pins.length > 1 ? (
        <View style={styles.marks}>
          {pins.map((pin, i) => (
            <View
              key={pin.clientId}
              style={[
                styles.mark,
                { backgroundColor: i === at ? colors.foreground : colors.border },
              ]}
            />
          ))}
        </View>
      ) : null}
      <View style={[styles.pinBadge, { backgroundColor: colors.raised }]}>
        <Pin size={14} color={colors.foreground} strokeWidth={2} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.label, { color: colors.mutedForeground }]}>
          {pins.length > 1 ? `Pinned · ${at + 1} of ${pins.length}` : 'Pinned'}
        </Text>
        <Text style={[styles.preview, { color: colors.foreground }]} numberOfLines={1}>
          {previewOf(shown, meId) || 'Message'}
        </Text>
      </View>
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  marks: { gap: 3, alignSelf: 'stretch', justifyContent: 'center' },
  mark: { width: 2.5, flex: 1, maxHeight: 12, borderRadius: 2 },
  pinBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
  label: { fontSize: 11.5, fontWeight: '600' },
  preview: { fontSize: 14, marginTop: 1 },
});

export default React.memo(PinnedBar);
