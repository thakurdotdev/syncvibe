import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { ROW_PRESS_SCALE } from '@/lib/motion';
import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

/** A lucide icon from components/ui/icons, for actions Ionicons has no good glyph for (pins). */
type Glyph = React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** One action in a chat sheet: an icon and what it does. */
const SheetOption = React.memo(function SheetOption({
  icon,
  glyph: Glyph,
  text,
  onPress,
  color,
}: {
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  glyph?: Glyph;
  text: string;
  onPress: () => void;
  color?: string;
}) {
  const { colors } = useTheme();
  const itemColor = color || colors.foreground;

  return (
    <PressableScale
      onPress={onPress}
      scaleTo={ROW_PRESS_SCALE}
      accessibilityRole='button'
      style={styles.optionItem}
    >
      {Glyph ? (
        <Glyph size={21} color={itemColor} strokeWidth={1.9} />
      ) : (
        <Ionicons name={icon} size={22} color={itemColor} />
      )}
      <Text style={[styles.optionText, { color: itemColor }]}>{text}</Text>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    height: 52,
    paddingHorizontal: 12,
  },
  optionText: { fontSize: 16, fontWeight: '500' },
});

export default SheetOption;
