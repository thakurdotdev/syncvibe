import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { BUTTON_PRESS_SCALE, EASE_OUT } from '@/lib/motion';
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, ReduceMotion } from 'react-native-reanimated';

const OPTIONS_ENTER = FadeInDown.duration(180)
  .easing(EASE_OUT)
  .withInitialValues({ opacity: 0, transform: [{ translateY: 6 }] })
  .reduceMotion(ReduceMotion.System);

const REACTIONS = [
  { emoji: '❤️', label: 'Heart' },
  { emoji: '😁', label: 'Grin' },
  { emoji: '🎉', label: 'Celebrate' },
  { emoji: '😳', label: 'Surprised' },
  { emoji: '💯', label: 'Hundred points' },
] as const;

export const LiveReactionPicker = memo(function LiveReactionPicker({
  onReact,
}: {
  onReact: (emoji: string) => void;
}) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);

  return (
    <View pointerEvents='box-none' style={styles.overlay}>
      <View
        style={[
          styles.picker,
          expanded && [
            styles.pill,
            { backgroundColor: colors.raised, borderColor: colors.hairline },
          ],
        ]}
      >
        {expanded && (
          <ScrollView
            style={styles.options}
            keyboardShouldPersistTaps='always'
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            <Animated.View entering={OPTIONS_ENTER}>
              {REACTIONS.map(({ emoji, label }) => (
                <PressableScale
                  key={emoji}
                  onPress={() => onReact(emoji)}
                  scaleTo={BUTTON_PRESS_SCALE}
                  accessibilityRole='button'
                  accessibilityLabel={`Send reaction: ${label}`}
                  style={styles.button}
                >
                  <Text style={styles.emoji} allowFontScaling={false}>
                    {emoji}
                  </Text>
                </PressableScale>
              ))}
            </Animated.View>
          </ScrollView>
        )}
        <PressableScale
          onPress={() => setExpanded((open) => !open)}
          scaleTo={BUTTON_PRESS_SCALE}
          accessibilityRole='button'
          accessibilityLabel={expanded ? 'Close live reactions' : 'Open live reactions'}
          accessibilityState={{ expanded }}
          style={styles.button}
        >
          {expanded ? (
            <Ionicons name='chevron-down' size={22} color={colors.foreground} />
          ) : (
            <Text style={styles.heart} allowFontScaling={false} accessible={false}>
              {REACTIONS[0].emoji}
            </Text>
          )}
        </PressableScale>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  picker: { maxHeight: '100%' },
  pill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 24,
    overflow: 'hidden',
  },
  // Keep the close button visible when the keyboard leaves less space for the list.
  options: { flexGrow: 0, flexShrink: 1 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heart: { fontSize: 22 },
  emoji: { fontSize: 25 },
});
