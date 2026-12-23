import { LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Children, createContext, Fragment, memo, useContext, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** Rows inside a card sit closer to its edges than rows on the page. */
const InCard = createContext(false);

/**
 * A titled run of rows. On the page by default: the spacing groups them, no surface needed.
 * `card` sets them on a surface with a line between rows, for a page that mixes rows with other
 * things (your profile), where the surface keeps each set together.
 */
export const SettingsGroup = memo(function SettingsGroup({
  title,
  card = false,
  children,
}: {
  title?: string;
  card?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const rows = Children.toArray(children);

  return (
    <View>
      {title ? (
        <Text style={[styles.title, { color: colors.mutedForeground }]} accessibilityRole='header'>
          {title}
        </Text>
      ) : null}
      {card ? (
        <InCard.Provider value>
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            {rows.map((row, index) => (
              <Fragment key={index}>
                {index > 0 && (
                  <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
                )}
                {row}
              </Fragment>
            ))}
          </View>
        </InCard.Provider>
      ) : (
        children
      )}
    </View>
  );
});

/**
 * One settings row: icon, label (+ optional detail under it, or a short `value` at the end), and
 * a chevron or custom trailing element.
 */
export const SettingsRow = memo(function SettingsRow({
  icon,
  label,
  detail,
  detailLines = 1,
  value,
  onPress,
  trailing,
  destructive = false,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  detail?: string;
  detailLines?: number;
  /** What it's set to, kept short: "Mono · System". */
  value?: string;
  onPress?: () => void;
  trailing?: ReactNode;
  destructive?: boolean;
}) {
  const { colors } = useTheme();
  const inCard = useContext(InCard);
  const tint = destructive ? colors.destructive : colors.foreground;
  const rowStyle = [styles.row, inCard && styles.cardRow];

  const content = (
    <>
      <Feather name={icon} size={20} color={destructive ? tint : colors.mutedForeground} />
      <View style={styles.text}>
        <Text style={[styles.label, { color: tint }]}>{label}</Text>
        {detail ? (
          <Text
            style={[styles.detail, { color: colors.mutedForeground }]}
            numberOfLines={detailLines}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.value, { color: colors.mutedForeground }]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {trailing ??
        (onPress && !destructive ? (
          <Ionicons name='chevron-forward' size={inCard ? 16 : 18} color={colors.mutedForeground} />
        ) : null)}
    </>
  );

  if (!onPress) return <View style={rowStyle}>{content}</View>;
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='button'
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={rowStyle}
    >
      {content}
    </PressableScale>
  );
});

const CARD_INSET = 16;
const ICON = 20;
const ICON_GAP = 16;

const styles = StyleSheet.create({
  title: { fontSize: 13, fontWeight: '600', paddingHorizontal: 20, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ICON_GAP,
    paddingHorizontal: 20,
    minHeight: 52,
    paddingVertical: 8,
  },
  cardRow: { paddingHorizontal: CARD_INSET, minHeight: 54 },
  card: { marginHorizontal: 16, borderRadius: 20, paddingVertical: 4, overflow: 'hidden' },
  // From under the label to the card's edge, as lists draw it.
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: CARD_INSET + ICON + ICON_GAP,
    marginRight: CARD_INSET,
  },
  text: { flex: 1, minWidth: 0 },
  label: { fontSize: 15.5, fontWeight: '500' },
  detail: { fontSize: 12.5, marginTop: 1 },
  value: { fontSize: 13.5, maxWidth: '45%', marginRight: -6 },
});
