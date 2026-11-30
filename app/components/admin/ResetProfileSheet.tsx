import { SettingsRow } from '@/components/profile/SettingsGroup';
import Toggle from '@/components/ui/Toggle';
import { useTheme } from '@/context/ThemeContext';
import type { FeatherIcon, ProfileField } from '@/lib/admin';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AdminActionSheet } from './AdminActionSheet';

const FIELDS: { field: ProfileField; label: string; detail: string; icon: FeatherIcon }[] = [
  { field: 'name', label: 'Name', detail: 'Becomes their username', icon: 'user' },
  { field: 'username', label: 'Username', detail: 'Becomes user + their id', icon: 'at-sign' },
  { field: 'bio', label: 'Bio', detail: 'Cleared', icon: 'align-left' },
  { field: 'picture', label: 'Profile picture', detail: 'Removed', icon: 'image' },
];

/** Clears what someone shows to others. The old values are kept in the audit log. */
export function ResetProfileSheet({
  isVisible,
  onClose,
  name,
  onConfirm,
}: {
  isVisible: boolean;
  onClose: () => void;
  name: string;
  onConfirm: (fields: ProfileField[], reason: string) => Promise<void>;
}) {
  const { colors } = useTheme();
  const [chosen, setChosen] = useState<ProfileField[]>([]);
  const toggle = (field: ProfileField) =>
    setChosen((list) =>
      list.includes(field) ? list.filter((f) => f !== field) : [...list, field]
    );

  return (
    <AdminActionSheet
      isVisible={isVisible}
      onClose={onClose}
      icon='edit-3'
      title={`Clear ${name}’s profile`}
      description='For a name, bio or picture that breaks the rules. They can set new ones afterwards.'
      confirmLabel={
        chosen.length
          ? `Clear ${chosen.length === 1 ? '1 field' : `${chosen.length} fields`}`
          : 'Clear'
      }
      canConfirm={chosen.length > 0}
      onConfirm={(reason) => onConfirm(chosen, reason)}
    >
      <View style={[styles.fields, { backgroundColor: colors.raised }]}>
        {FIELDS.map(({ field, label, detail, icon }) => (
          <SettingsRow
            key={field}
            icon={icon}
            label={label}
            detail={detail}
            onPress={() => toggle(field)}
            trailing={
              <Toggle
                value={chosen.includes(field)}
                onValueChange={() => toggle(field)}
                accessibilityLabel={`Clear ${label.toLowerCase()}`}
              />
            }
          />
        ))}
      </View>
    </AdminActionSheet>
  );
}

const styles = StyleSheet.create({
  fields: { borderRadius: 14, paddingVertical: 2, overflow: 'hidden' },
});
