import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { interpolateColor } from 'react-native-reanimated';
import { SettingsGroup as Group, SettingsRow as Row } from '@/components/profile/SettingsGroup';
import { Button as BaseButton, type ButtonProps } from '@/components/ui/button';
import { Input as BaseInput, type InputProps } from '@/components/ui/input';
import { useTheme } from '@/context/ThemeContext';
import { voiceGlow } from '@/theme/color';
import { fonts } from '@/theme/typography';
import { alpha } from '@/lib/color';

const [pink, blue, cyan] = voiceGlow.live;
const start = { x: 0, y: 0 };
const end = { x: 1, y: 1 };

export function VoiceSurface({
  children,
  filled = false,
}: {
  children: ReactNode;
  filled?: boolean;
}) {
  const { colors } = useTheme();
  const tint = (color: string) =>
    interpolateColor(
      filled ? 0.28 : 0.045,
      [0, 1],
      [filled ? colors.foreground : colors.card, color]
    );
  return (
    <LinearGradient
      start={start}
      end={end}
      colors={[alpha(pink, 0.46), alpha(blue, 0.24), alpha(cyan, 0.5)]}
      style={styles.edge}
    >
      <LinearGradient
        start={start}
        end={end}
        colors={[tint(pink), tint(blue), tint(cyan)]}
        style={styles.inner}
      >
        {children}
      </LinearGradient>
    </LinearGradient>
  );
}

export function SettingsGroup({ title, children }: ComponentProps<typeof Group>) {
  return (
    <Group title={title}>
      <View style={styles.rows}>{children}</View>
    </Group>
  );
}
export function SettingsRow(props: ComponentProps<typeof Row>) {
  return (
    <VoiceSurface>
      <Row {...props} />
    </VoiceSurface>
  );
}
export function Input(props: InputProps) {
  const { colors } = useTheme();
  return (
    <BaseInput
      {...props}
      variant='outline'
      inputStyle={{ borderRadius: 22, backgroundColor: colors.card }}
    />
  );
}
export function Button({ variant = 'default', style, disabled, ...props }: ButtonProps) {
  const { colors } = useTheme();
  const filled = variant === 'default';
  return (
    <View style={[styles.action, disabled && styles.disabled]}>
      <VoiceSurface filled={filled}>
        <BaseButton
          {...props}
          disabled={disabled}
          variant='ghost'
          style={[style, styles.button]}
          textStyle={{
            fontFamily: fonts.displaySemibold,
            color: filled ? colors.background : colors.foreground,
          }}
        />
      </VoiceSurface>
    </View>
  );
}
const styles = StyleSheet.create({
  edge: { padding: 1, borderRadius: 28 },
  inner: { borderRadius: 27, overflow: 'hidden' },
  rows: { gap: 10 },
  action: { flexShrink: 1 },
  button: { borderRadius: 27, minHeight: 46, paddingHorizontal: 14 },
  disabled: { opacity: 0.48 },
});
