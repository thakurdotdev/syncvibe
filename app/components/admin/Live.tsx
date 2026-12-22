import Avatar from '@/components/chat/Avatar';
import { useTheme } from '@/context/ThemeContext';
import { useAppActive } from '@/hooks/useAppActive';
import { useUser } from '@/context/UserContext';
import { adminApi, formatAgo, useAdminAccess, type LivePerson, type LiveRoom } from '@/lib/admin';
import { typography } from '@/theme/typography';
import useApi from '@/utils/hooks/useApi';
import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

export function useLive(enabled = true) {
  const { user } = useUser();
  const { can } = useAdminAccess();
  const api = useApi();
  const focused = useIsFocused();
  const foreground = useAppActive();
  const active = enabled && foreground && focused && can('dashboard.view') && can('users.view');
  return useQuery({
    queryKey: ['admin', 'live', user?.userid],
    queryFn: () => adminApi.live(api),
    enabled: active,
    refetchInterval: active ? 15000 : false,
    gcTime: 0,
    retry: 1,
  });
}
export const liveLabel = (person: LivePerson) =>
  [person.room ? 'In ' + person.room : person.listening ? 'Listening' : 'Online', person.track]
    .filter(Boolean)
    .join(' · ');
export const openPanel = (panel: string, room?: number) =>
  router.push({
    pathname: '/admin',
    params: { panel, ...(room !== undefined ? { room: String(room) } : {}) },
  });
export function Heading({
  title,
  link,
  onPress,
}: {
  title: string;
  link?: string;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.heading}>
      <Text
        accessibilityRole='header'
        style={[typography.headingMd, { color: colors.foreground, flex: 1 }]}
      >
        {title}
      </Text>
      {link && (
        <Pressable hitSlop={8} onPress={onPress}>
          <Text style={{ color: colors.mutedForeground }}>{link} ›</Text>
        </Pressable>
      )}
    </View>
  );
}
export function Note({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text style={[styles.note, { color: colors.mutedForeground }]}>{children}</Text>;
}
export function People({ people }: { people: LivePerson[] }) {
  const { colors } = useTheme();
  const [limit, setLimit] = useState(40);
  if (!people.length) return <Note>No matching connections right now.</Note>;
  return (
    <View style={[styles.card, { backgroundColor: colors.card }]}>
      {people.slice(0, limit).map((person, index) => (
        <Pressable
          key={person.userid}
          accessibilityRole='button'
          onPress={() =>
            router.push({ pathname: '/admin-user', params: { id: String(person.userid) } })
          }
          style={[
            styles.row,
            { borderColor: colors.hairline, borderTopWidth: index ? StyleSheet.hairlineWidth : 0 },
          ]}
        >
          <View>
            <Avatar name={person.name} profilepic={person.profilepic ?? undefined} size='sm' />
            <View
              style={[styles.dot, { backgroundColor: colors.live, borderColor: colors.card }]}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>
              {person.name}
            </Text>
            <Text numberOfLines={2} style={{ color: colors.mutedForeground, fontSize: 13 }}>
              {liveLabel(person)}
            </Text>
          </View>
          <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
            {person.platforms.map((v) => (v === 'app' ? 'Android' : 'Web')).join(' + ')} ›
          </Text>
        </Pressable>
      ))}
      {people.length > limit && (
        <Pressable
          accessibilityRole='button'
          style={styles.row}
          onPress={() => setLimit(limit + 40)}
        >
          <Text style={{ color: colors.foreground }}>
            Show more · {people.length - limit} remaining
          </Text>
        </Pressable>
      )}
    </View>
  );
}
export function LivePanel({
  query,
  panel,
  roomId,
}: {
  query: ReturnType<typeof useLive>;
  panel: string;
  roomId: number;
}) {
  const { colors } = useTheme();
  if (query.isError) return <Note>{query.error.message}. Pull down to retry.</Note>;
  if (!query.data) return <ActivityIndicator color={colors.primary} />;
  const { people } = query.data;
  const rooms =
    panel === 'Shared rooms'
      ? query.data.rooms.filter((room) => room.count >= 2)
      : query.data.rooms;
  const roomsOnly = panel === 'Live rooms' || panel === 'Shared rooms';
  const listeners = people.filter((p) => p.listening);
  const roomLabel = (room: LiveRoom) => room.name || 'Room details hidden';
  const roomInfo = (room: LiveRoom) =>
    room.count + ' connected · Created ' + formatAgo(new Date(room.createdAt).toISOString());
  if (panel === 'Room') {
    const room = rooms.find((r) => r.createdAt === roomId);
    if (!room) return <Note>This room is no longer live.</Note>;
    const host = people.find((p) => p.userid === room.host);
    return (
      <>
        <Heading title={roomLabel(room)} />
        <Note>{roomInfo(room)}</Note>
        {room.name && <Note>{room.playing ? room.track || 'Playing' : 'No active playback'}</Note>}
        {host && (
          <>
            <Heading title='Host' />
            <People people={[host]} />
          </>
        )}
        {room.members.some((id) => id !== room.host) && (
          <>
            <Heading title='Visible listeners' />
            <People
              people={people.filter(
                (p) => room.members.includes(p.userid) && p.userid !== room.host
              )}
            />
          </>
        )}
        {room.count > room.members.length && (
          <Note>Some participants have not shared their activity with you.</Note>
        )}
      </>
    );
  }
  if (panel === 'Overview')
    return (
      <>
        <Heading title='Right now' link='View live' onPress={() => openPanel('Live')} />
        <View style={[styles.card, { backgroundColor: colors.card, flexDirection: 'row' }]}>
          {(
            [
              ['Online', people.length, 'Live'],
              ['Listening', listeners.length, 'Listening'],
              ['Live rooms', rooms.length, 'Live rooms'],
            ] as const
          ).map(([label, count, target], index) => (
            <Pressable
              key={label}
              accessibilityRole='button'
              onPress={() => openPanel(target)}
              style={[
                styles.stat,
                {
                  borderColor: colors.hairline,
                  borderLeftWidth: index ? StyleSheet.hairlineWidth : 0,
                },
              ]}
            >
              <Text style={[typography.displayLg, { color: colors.foreground }]}>{count}</Text>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>{label} ›</Text>
            </Pressable>
          ))}
        </View>
        <Note>Listening counts only activity shared with you.</Note>
      </>
    );
  const filtered =
    panel === 'Listening'
      ? listeners
      : panel === 'In rooms'
        ? people.filter((p) => p.room)
        : people;
  return (
    <>
      {!roomsOnly && (
        <>
          <Heading title={'Online · ' + filtered.length} />
          <People people={filtered} />
          <Note>
            Listening and room details are limited to activity shared with you. Refreshed every 15
            seconds.
          </Note>
        </>
      )}
      {(panel === 'Live' || roomsOnly) && (
        <>
          <Heading title={'Live rooms · ' + rooms.length} />
          {!rooms.length && <Note>No connected rooms.</Note>}
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            {rooms.map((room, index) => (
              <Pressable
                key={room.createdAt}
                accessibilityRole='button'
                onPress={() => openPanel('Room', room.createdAt)}
                style={[
                  styles.row,
                  {
                    borderColor: colors.hairline,
                    borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: colors.foreground }]}>{roomLabel(room)}</Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 13 }}>
                    {roomInfo(room)}
                  </Text>
                </View>
                <Text style={{ color: colors.mutedForeground }}>›</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </>
  );
}
const styles = StyleSheet.create({
  heading: {
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  card: { marginHorizontal: 16, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 14, minHeight: 62 },
  name: { fontWeight: '600', fontSize: 15, marginBottom: 3 },
  note: { marginHorizontal: 18, fontSize: 13, lineHeight: 19 },
  dot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  stat: { flex: 1, alignItems: 'center', marginVertical: 14, gap: 4 },
});
