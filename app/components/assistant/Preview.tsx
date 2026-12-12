import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/context/ThemeContext';
import type { Draft, Music } from '@/lib/assistant/actions';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PersonResult } from '@/queries/useSearch';

export function MessagePreview({
  draft,
  busy,
  onSend,
}: {
  draft: Draft;
  busy: boolean;
  onSend: (person: PersonResult, draft: Draft) => void;
}) {
  const { colors } = useTheme();
  const [recipient, setRecipient] = useState(
    draft.people.length === 1 ? draft.people[0] : undefined
  );
  const [body, setBody] = useState(draft.body);
  return (
    <View style={styles.section}>
      <SettingsGroup title='Send to' card>
        {draft.people.map((person) => (
          <SettingsRow
            key={person.userid}
            label={person.name}
            detail={person.username ? '@' + person.username : undefined}
            icon={recipient === person ? 'check-circle' : 'user'}
            onPress={busy ? undefined : () => setRecipient(person)}
          />
        ))}
      </SettingsGroup>
      {draft.song ? (
        <Text style={[styles.heading, { color: colors.foreground }]}>
          Share “{draft.song.name}”
        </Text>
      ) : (
        <Input labelText='Message' value={body} editable={!busy} onChangeText={setBody} />
      )}
      <Button
        title={
          recipient
            ? 'Send to ' + (recipient.username ? '@' + recipient.username : recipient.name)
            : 'Choose a recipient'
        }
        disabled={busy || !recipient || (!body.trim() && !draft.song)}
        onPress={() => recipient && onSend(recipient, { ...draft, body })}
      />
    </View>
  );
}

export function MusicPreview({
  music,
  busy,
  onPlay,
  onSave,
}: {
  music: Music;
  busy: boolean;
  onPlay: () => void;
  onSave: (name: string, alsoPlay: boolean) => void;
}) {
  const { colors } = useTheme();
  const { songs, filters } = music;
  const [name, setName] = useState(filters.playlist ?? '');
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(Boolean(filters.playlist));
  const description = [filters.title, ...filters.artists, filters.mood].filter(Boolean).join(' · ');
  return (
    <View style={styles.section}>
      <Text style={[styles.heading, { color: colors.foreground }]}>
        {songs.length} {songs.length === 1 ? 'match' : 'matches'}
        {description ? ' · ' + description : ''}
      </Text>
      <SettingsGroup card>
        {songs.slice(0, expanded ? songs.length : 4).map((song) => (
          <SettingsRow icon='music' key={song.id} label={song.name} detail={song.subtitle} />
        ))}
      </SettingsGroup>
      {songs.length > 4 && (
        <Button
          variant='ghost'
          size='sm'
          title={expanded ? 'Show less' : 'Show all songs'}
          onPress={() => setExpanded(!expanded)}
        />
      )}
      {saving ? (
        <>
          <Input
            labelText='Playlist name'
            value={name}
            onChangeText={setName}
            editable={!busy}
            maxLength={80}
          />
          <Button
            title='Create and play'
            disabled={busy || !name.trim()}
            onPress={() => onSave(name, true)}
          />
          <Button
            title='Create only'
            variant='outline'
            disabled={busy || !name.trim()}
            onPress={() => onSave(name, false)}
          />
        </>
      ) : (
        <>
          <Button title='Play again' disabled={busy} onPress={onPlay} />
          <Button
            title='Save as playlist'
            variant='outline'
            disabled={busy}
            onPress={() => setSaving(true)}
          />
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  section: { gap: 12 },
  heading: { fontSize: 18, fontWeight: '600' },
});
