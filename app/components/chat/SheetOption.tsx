import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { ROW_PRESS_SCALE } from '@/lib/motion';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

/** One action in a chat sheet: an icon and what it does. */
const SheetOption = React.memo(function SheetOption({
  icon,
  text,
  onPress,
  color,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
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
      <Ionicons name={icon} size={22} color={itemColor} />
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
