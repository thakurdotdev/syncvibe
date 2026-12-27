import { beginHandoff } from '@/lib/assistant/motion';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useGroupMusic } from '@/context/GroupMusicContext';
import { useChat } from '@/context/SocketContext';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { useGroupInviteStore } from '@/stores/groupMusic/groupInviteStore';
import { guestSelection } from '@/lib/assistant/host';
import { getDeviceId } from '@/utils/deviceId';
import { toast } from '@/context/ToastContext';
import { sendRoomCommand } from '@/stores/groupMusic/roomProtocol';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { roomNameFor } from '@/lib/roomSeed';
import { privateInput } from '@/lib/assistant/commands';
import type { RoomReview } from '@/lib/assistant/actions';
import type { useAssistant } from '@/lib/assistant/useAssistant';

export function RoomPreview({
  plan,
  assistant,
}: {
  plan: RoomReview;
  assistant: ReturnType<typeof useAssistant>;
}) {
  const { user } = useUser();
  const { colors } = useTheme();
  const { socket } = useChat();
  const { createGroup, openSavedRoom, sendInvite } = useGroupMusic();
  const [name, setName] = useState(
    plan.kind === 'create_room' || plan.kind === 'host_room'
      ? plan.name || roomNameFor(user?.name)
      : ''
  );
  const [choices, setChoices] = useState<number[]>(() =>
    plan.kind === 'host_room' ? plan.guests.map((g) => (g.people.length === 1 ? 0 : -1)) : []
  );
  const guestIds = plan.kind === 'host_room' ? guestSelection(plan.guests, choices) : null;
  const [selected, setSelected] = useState<number>();
  const person = 'people' in plan && selected !== undefined ? plan.people[selected] : undefined;
  const saved =
    plan.kind === 'saved_rooms' && selected !== undefined ? plan.rooms[selected] : undefined;
  const label =
    plan.kind === 'host_room'
      ? 'Start room and invite ' + plan.guests.length
      : plan.kind === 'create_room'
        ? 'Create room'
        : plan.kind === 'saved_rooms'
          ? 'Open room'
          : plan.kind === 'invite'
            ? 'Send invitation'
            : 'Make co-host';

  function confirm() {
    void assistant.run(async (active) => {
      if (!active() || !user || !socket?.connected)
        throw new Error('Reconnect to Rooms and try again.');
      const { currentGroup, groupMembers, isRejoining } = useGroupSessionStore.getState();
      if (plan.kind === 'host_room') {
        if (!guestIds || !name.trim() || privateInput(name))
          throw new Error('Check the room name and choose different guests.');
        const deviceId = await getDeviceId();
        if (!active()) return;
        const state = useGroupSessionStore.getState();
        if (state.currentGroup || state.isRejoining || !socket.connected)
          throw new Error('Check your room connection first.');
        useGroupInviteStore.setState({ inviteOnCreate: null });
        type HostReply = { groupId?: string; failed?: number[]; error?: string };
        const reply = await new Promise<HostReply>((resolve) => {
          socket
            .timeout(20000)
            .emit(
              'assistant:host',
              { name: name.trim(), deviceId, guestIds },
              (err: unknown, data?: HostReply) =>
                resolve(
                  err || !data ? { error: 'No reply. Check Rooms before trying again.' } : data
                )
            );
        });
        if (!active()) return;
        if (!reply.groupId) throw new Error(reply.error ?? 'Couldn’t confirm the room.');
        if (useGroupSessionStore.getState().currentGroup?.id !== reply.groupId)
          throw new Error('The room changed. Check Rooms.');
        const missed = plan.guests
          .filter((_, i) => reply.failed?.includes(guestIds[i]!))
          .map((g) => g.query);
        toast(
          missed.length
            ? 'Room started. Couldn’t invite ' + missed.join(', ')
            : 'Room started and invitations sent.',
          { type: missed.length ? 'info' : 'success' }
        );
        assistant.edit('');
        beginHandoff({ room: name || 'Rooms' });
        router.navigate('/(tabs)/group-music');
        return;
      }
      if (plan.kind === 'create_room' || plan.kind === 'saved_rooms') {
        if (currentGroup || isRejoining) throw new Error('Leave your current room first.');
        if (plan.kind === 'create_room' && (!name.trim() || privateInput(name)))
          throw new Error('Choose a room name without private details.');
        // A pending chat invitation must never be attached to an assistant-created room.
        useGroupInviteStore.setState({ inviteOnCreate: null });
        if (plan.kind === 'create_room')
          createGroup(
            name.trim(),
            plan.songs.length ? { songs: plan.songs, playing: true, positionMs: 0 } : null
          );
        else if (saved) openSavedRoom(saved);
        else return;
        assistant.edit('');
        beginHandoff({ room: saved?.name || name || 'Rooms' });
        router.navigate('/(tabs)/group-music');
        return;
      }
      if (!person || currentGroup?.id !== plan.roomId)
        throw new Error('The room changed. Ask again.');
      if (plan.kind === 'invite') {
        sendInvite(Number(person.userid));
      } else {
        if (
          String(currentGroup.createdBy) !== String(user.userid) ||
          !groupMembers.some((member) => String(member.userId) === String(person.userid))
        )
          throw new Error('Check your host permissions and the listener list.');
        const reply = await sendRoomCommand(socket, plan.roomId, 'set-cohost', {
          userId: person.userid,
          enabled: true,
        });
        if (!reply.ok) throw new Error(reply.error ?? 'Could not update co-host.');
      }
      if (active()) {
        assistant.edit('');
        if (plan.kind === 'invite')
          assistant.complete('Invitation requested for ' + person.name, 'Requested');
        else assistant.succeeded(person.name + ' is now a co-host', 'room');
      }
    });
  }
  return (
    <View style={{ gap: 12 }}>
      {plan.kind === 'host_room' ? (
        <>
          <Input labelText='Room name' value={name} onChangeText={setName} maxLength={80} />
          <Text style={{ color: colors.mutedForeground }}>
            Start a shared mix and send invitations to the selected accounts. Autoplay adapts as
            listeners join and skip songs.
          </Text>
          {plan.guests.map((guest, index) => (
            <SettingsGroup key={guest.query} card title={'Invite ' + guest.query}>
              {guest.people.map((p, i) => (
                <SettingsRow
                  key={p.userid}
                  icon={choices[index] === i ? 'check-circle' : 'user'}
                  label={p.name}
                  detail={p.username ? '@' + p.username : 'Account ' + p.userid}
                  onPress={() =>
                    setChoices((prev) => prev.map((value, j) => (index === j ? i : value)))
                  }
                />
              ))}
            </SettingsGroup>
          ))}
          {!guestIds && (
            <Text style={{ color: colors.mutedForeground }}>
              Choose a different account for each guest.
            </Text>
          )}
        </>
      ) : plan.kind === 'create_room' ? (
        <>
          <Input labelText='Room name' value={name} onChangeText={setName} maxLength={80} />
          <Text style={{ color: colors.mutedForeground }}>
            {plan.songs.length
              ? 'Start with “' +
                plan.songs[0]!.name +
                '”' +
                (plan.songs.length > 1 ? ' and ' + (plan.songs.length - 1) + ' more' : '')
              : 'Start with an empty queue'}
          </Text>
        </>
      ) : plan.kind === 'saved_rooms' ? (
        <SettingsGroup card title='Saved rooms'>
          {plan.rooms.map((room, i) => (
            <SettingsRow
              key={room.id}
              icon={selected === i ? 'check-circle' : 'music'}
              label={room.name}
              detail={room.songCount + ' songs'}
              onPress={() => setSelected(i)}
            />
          ))}
        </SettingsGroup>
      ) : (
        <SettingsGroup
          card
          title={(plan.kind === 'invite' ? 'Invite to ' : 'Make co-host in ') + plan.roomName}
        >
          {plan.people.map((p, i) => (
            <SettingsRow
              key={p.userid}
              icon={selected === i ? 'check-circle' : 'user'}
              label={p.name}
              detail={p.username ? '@' + p.username : undefined}
              onPress={() => setSelected(i)}
            />
          ))}
        </SettingsGroup>
      )}
      <Button
        title={label}
        disabled={
          plan.kind === 'host_room'
            ? !guestIds || !name.trim()
            : plan.kind === 'create_room'
              ? !name.trim()
              : selected === undefined
        }
        onPress={confirm}
      />
      <Button title='Cancel' variant='ghost' onPress={assistant.cancel} />
    </View>
  );
}
