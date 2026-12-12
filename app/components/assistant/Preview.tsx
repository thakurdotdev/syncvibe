import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { usePlayerStore } from '@/stores/playerStore';
import { TrackRow } from '@/components/music/detail/TrackRow';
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
  onAsk,
  onSave,
}: {
  music: Music;
  busy: boolean;
  onPlay: (index: number) => void;
  onAsk: () => void;
  onSave: (name: string, alsoPlay: boolean) => void;
}) {
  const { colors } = useTheme();
  const { songs, filters } = music;
  const [name, setName] = useState(filters.playlist ?? '');
  const [expanded, setExpanded] = useState(false);
  const currentId = usePlayerStore((s) =>
    s.activePlayerMode === 'group' ? undefined : s.currentSong?.id
  );
  const current = songs.findIndex((song) => song.id === currentId);
  const start = expanded ? 0 : Math.max(0, Math.min(songs.length - 4, Math.floor(current / 4) * 4));
  const visible = expanded ? songs : songs.slice(start, start + 4);
  const [saving, setSaving] = useState(Boolean(filters.playlist));
  return (
    <View style={styles.section}>
      <View style={[styles.tracks, { backgroundColor: colors.card }]}>
        {visible.map((song, index) => (
          <TrackRow key={song.id} song={song} index={start + index} onPlay={onPlay} dropAlbum />
        ))}
      </View>
      {songs.length > 4 && (
        <Button
          variant='ghost'
          size='sm'
          title={expanded ? 'Show less' : 'Show all ' + songs.length + ' songs'}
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
          <Button title='Cancel' variant='ghost' size='sm' onPress={() => setSaving(false)} />
        </>
      ) : (
        <View style={styles.actions}>
          <Button
            title='Ask again'
            size='sm'
            variant='default'
            style={styles.pill}
            onPress={onAsk}
          />
          <Button
            title='Save as playlist'
            size='sm'
            style={styles.pill}
            variant='outline'
            onPress={() => setSaving(true)}
          />
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  section: { gap: 12 },
  actions: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 10 },
  pill: { borderRadius: 24, minHeight: 44, paddingHorizontal: 18 },
  tracks: { paddingVertical: 6, borderRadius: 22, marginHorizontal: -6 },
  heading: { fontSize: 18, fontWeight: '600' },
});
