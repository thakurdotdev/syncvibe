import Avatar from '@/components/chat/Avatar';
import VideoViewer from '@/components/chat/VideoViewer';
import ImageGallery, { type GalleryPhoto } from '@/components/ImageGallery';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { StackHeader } from '@/components/ui/AppHeader';
import { CachedImage } from '@/components/ui/CachedImage';
import { ConfirmSheet } from '@/components/ui/ConfirmSheet';
import PressableScale from '@/components/ui/PressableScale';
import { Button } from '@/components/ui/button';
import { Segmented, type SegmentOption } from '@/components/ui/Segmented';
import Toggle from '@/components/ui/Toggle';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { formatBytes, formatDuration, isVoiceMessage } from '@/lib/attachments';
import {
  clearConversation,
  freshAttachment,
  loadShared,
  loadSharedSongs,
  setBlocked,
  setMuted,
  type SharedKind,
} from '@/lib/chat';
import { allowGallery } from '@/lib/chatFiles';
import { useListenTogether } from '@/hooks/useListenTogether';
import { useChat } from '@/context/SocketContext';
import { useUser } from '@/context/UserContext';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { listeningLine, useListeningNow } from '@/hooks/useListeningNow';
import { songArtists, songCoverOf } from '@/lib/chatSongs';
import { LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { selectConversation, useChatStore, type ChatMessage } from '@/stores/chatStore';
import { useMediaStore } from '@/stores/mediaStore';
import { getOptimizedImageUrl } from '@/utils/Cloudinary';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCollection } from '@/components/music/detail/useCollection';
import type { Song } from '@/types/song';
import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const TABS: SegmentOption<SharedKind>[] = [
  { value: 'media', label: 'Media' },
  { value: 'songs', label: 'Songs' },
  { value: 'links', label: 'Links' },
  { value: 'files', label: 'Files' },
];

const EMPTY: Record<SharedKind, string> = {
  media: 'Photos and videos you send each other show here.',
  songs: 'Songs you share with each other show here.',
  links: 'Links you send each other show here.',
  files: 'Files and voice messages show here.',
};

const GRID_COLUMNS = 3;
const GRID_GAP = 3;
const SIDE = 16;

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const firstLink = (message: ChatMessage) =>
  message.link?.url ?? /https?:\/\/\S+/i.exec(message.body ?? '')?.[0] ?? null;

/** A grid row of media, one shared item, or (Songs) one of "Our songs" at its place in the list. */
type Row = { key: string; items: ChatMessage[]; songIndex?: number };

/** Goes back to the chat underneath, at this message. */
const showInChat = (message: { conversationId: number; id: number | null }) => {
  if (message.id == null) return;
  useChatStore.getState().requestJump(message.conversationId, message.id);
  router.back();
};

const NO_SONGS: Song[] = [];

/**
 * Everything about one chat: who it's with, its settings (mute, saving to the gallery), what's
 * been shared in it, and blocking or deleting it. Opened from the chat's header.
 */
export default function ChatInfoScreen() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversationId = Number(id);
  const conversation = useChatStore(selectConversation(conversationId));
  const meId = useChatStore((s) => s.meId);
  const isOnline = useChatStore((s) =>
    Boolean(conversation && !conversation.blocked && s.presence[conversation.peer.userid]?.online)
  );
  const listenTogether = useListenTogether();
  const activity = useListeningNow(conversation?.peer.userid, isOnline && !conversation?.blocked);
  const listening = listeningLine(activity);
  const { socket } = useChat();
  const { user } = useUser();
  const currentRoomId = useGroupSessionStore((s) => s.currentGroup?.id);
  // They're in a room you aren't: friends can join it from here.
  const joinable = activity?.room && activity.room.id !== currentRoomId ? activity.room : null;
  const joinTheirRoom = useCallback(() => {
    if (!joinable || !user) return;
    if (!socket?.connected) {
      toast("You're offline. Try again in a moment.", { type: 'error' });
      return;
    }
    useGroupSessionStore.getState().joinGroup(socket, user, joinable.id);
    router.navigate('/(tabs)/group-music');
  }, [joinable, socket, user]);

  const [tab, setTab] = useState<SharedKind>('media');
  const [confirm, setConfirm] = useState<'block' | 'delete' | null>(null);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState<ChatMessage | null>(null);

  const peerName = conversation?.peer.name ?? '';
  const firstName = peerName.split(' ')[0] || 'them';
  const muted = Boolean(conversation?.muted);
  const blocked = Boolean(conversation?.blocked);

  const savesToGallery = useMediaStore((s) => s.galleryChats[conversationId] != null);
  const setChatGallery = useMediaStore((s) => s.setChatGallery);
  const toggleGallery = useCallback(
    async (on: boolean) => {
      if (on && !(await allowGallery())) {
        toast('Allow SyncVibe to add photos and videos in your phone settings', { type: 'error' });
        return;
      }
      setChatGallery(conversationId, on);
    },
    [conversationId, setChatGallery]
  );
  const toggleMuted = useCallback(
    (on: boolean) =>
      setMuted(conversationId, on).catch((error: Error) =>
        toast(error.message || "Couldn't change that. Try again.", { type: 'error' })
      ),
    [conversationId]
  );

  const shared = useInfiniteQuery({
    queryKey: ['chat', 'shared', conversationId, tab],
    queryFn: ({ pageParam }) => loadShared(conversationId, tab, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => (last.hasMore ? (last.messages.at(-1)?.id ?? null) : null),
    enabled: Number.isFinite(conversationId) && tab !== 'songs',
  });
  // Songs are "Our songs": each one once, playable as a list.
  const ourSongs = useQuery({
    queryKey: ['chat', 'our-songs', conversationId],
    queryFn: () => loadSharedSongs(conversationId),
    enabled: Number.isFinite(conversationId) && tab === 'songs',
  });
  const songList = useMemo(
    () => ourSongs.data?.map((entry) => entry.song) ?? NO_SONGS,
    [ourSongs.data]
  );
  const collection = useCollection(songList);
  const listQuery = tab === 'songs' ? ourSongs : shared;
  const messages = useMemo(
    () => shared.data?.pages.flatMap((page) => page.messages) ?? [],
    [shared.data]
  );

  // Media lays out as a grid: rows of three.
  const rows = useMemo<Row[]>(() => {
    if (tab === 'songs') {
      return (ourSongs.data ?? []).map((entry, index) => ({
        key: `song-${entry.song.id}`,
        items: [],
        songIndex: index,
      }));
    }
    if (tab !== 'media') return messages.map((m) => ({ key: m.clientId, items: [m] }));
    const grid: Row[] = [];
    for (let i = 0; i < messages.length; i += GRID_COLUMNS) {
      const items = messages.slice(i, i + GRID_COLUMNS);
      grid.push({ key: items[0].clientId, items });
    }
    return grid;
  }, [messages, tab, ourSongs.data]);

  const photos = useMemo(
    () => messages.filter((m) => m.attachment?.url && (m.attachment.kind ?? 'image') === 'image'),
    [messages]
  );
  const galleryPhotos = useMemo<GalleryPhoto[]>(
    () =>
      galleryIndex == null
        ? []
        : photos.map((m) => ({
            url: m.attachment!.url!,
            name: m.attachment!.name,
            title: m.senderId === meId ? 'You' : peerName,
            subtitle: formatDay(m.createdAt),
            caption: m.body,
          })),
    [galleryIndex, photos, meId, peerName]
  );

  const openMedia = useCallback(
    (message: ChatMessage) => {
      if (message.attachment?.kind === 'video') {
        freshAttachment(message)
          .then((attachment) => attachment?.url && setPlaying({ ...message, attachment }))
          .catch(() => toast("Couldn't open the video. Try again.", { type: 'error' }));
        return;
      }
      const index = photos.findIndex((m) => m.id === message.id);
      if (index !== -1) setGalleryIndex(index);
    },
    [photos]
  );

  const tile = (width - SIDE * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;

  const renderRow = useCallback(
    ({ item }: { item: Row }) => {
      if (tab === 'media') {
        return (
          <View style={[styles.gridRow, { gap: GRID_GAP }]}>
            {item.items.map((m) => {
              const video = m.attachment?.kind === 'video';
              const uri = m.attachment?.id
                ? m.attachment.url
                : getOptimizedImageUrl(m.attachment?.url ?? '', { thumbnail: true });
              return (
                <PressableScale
                  key={m.clientId}
                  onPress={() => openMedia(m)}
                  onLongPress={() => showInChat(m)}
                  scaleTo={ROW_PRESS_SCALE}
                  accessibilityRole='imagebutton'
                  accessibilityLabel={`${video ? 'Video' : 'Photo'} from ${formatDay(m.createdAt)}. Hold to show it in the chat`}
                  style={[
                    styles.tile,
                    {
                      width: tile,
                      height: tile,
                      backgroundColor: video ? '#0c0c0d' : colors.raised,
                    },
                  ]}
                >
                  {!video && uri ? (
                    <CachedImage source={{ uri }} style={StyleSheet.absoluteFill} />
                  ) : null}
                  {video ? (
                    <View style={styles.videoBadge}>
                      <Ionicons name='play' size={14} color='#fff' />
                      {m.attachment?.durationSec ? (
                        <Text style={styles.videoTime}>
                          {formatDuration(m.attachment.durationSec)}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </PressableScale>
              );
            })}
          </View>
        );
      }

      if (tab === 'songs' && item.songIndex != null) {
        const entry = ourSongs.data?.[item.songIndex];
        if (!entry) return null;
        const artists = songArtists(entry.song);
        const sharer = entry.sharedBy === meId ? 'You' : firstName;
        return (
          <PressableScale
            onPress={() => void collection.playAt(item.songIndex!)}
            onLongPress={() => showInChat({ conversationId, id: entry.messageId })}
            scaleTo={ROW_PRESS_SCALE}
            unstable_pressDelay={LIST_PRESS_DELAY}
            accessibilityRole='button'
            accessibilityLabel={`${entry.song.name}${artists ? ` by ${artists}` : ''}. Tap to play from here, hold to show it in the chat`}
            style={styles.row}
          >
            <View style={[styles.cover, { backgroundColor: colors.raised }]}>
              <CachedImage
                source={{ uri: songCoverOf(entry.song) }}
                style={StyleSheet.absoluteFill}
              />
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={1}>
                {entry.song.name}
              </Text>
              <Text style={[styles.rowDetail, { color: colors.mutedForeground }]} numberOfLines={1}>
                {[artists, `${sharer} · ${formatDay(entry.sharedAt)}`].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </PressableScale>
        );
      }

      const m = item.items[0];
      const fromWho = m.senderId === meId ? 'You' : firstName;
      if (tab === 'links') {
        const url = firstLink(m);
        let host = '';
        try {
          host = url ? new URL(url).host : '';
        } catch {
          // Not a link a URL can be made from: its text stands in.
        }
        return (
          <PressableScale
            onPress={() => url && WebBrowser.openBrowserAsync(url).catch(() => {})}
            onLongPress={() => showInChat(m)}
            scaleTo={ROW_PRESS_SCALE}
            unstable_pressDelay={LIST_PRESS_DELAY}
            accessibilityRole='link'
            accessibilityHint='Opens the link. Hold to show it in the chat'
            style={styles.row}
          >
            <View style={[styles.cover, styles.iconBox, { backgroundColor: colors.raised }]}>
              <Ionicons name='link' size={20} color={colors.foreground} />
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={1}>
                {m.link?.title || host || url}
              </Text>
              <Text style={[styles.rowDetail, { color: colors.mutedForeground }]} numberOfLines={1}>
                {`${m.link?.siteName || host} · ${fromWho} · ${formatDay(m.createdAt)}`}
              </Text>
            </View>
          </PressableScale>
        );
      }
      const voice = isVoiceMessage(m.attachment);
      return (
        <PressableScale
          onPress={() => showInChat(m)}
          scaleTo={ROW_PRESS_SCALE}
          unstable_pressDelay={LIST_PRESS_DELAY}
          accessibilityRole='button'
          accessibilityHint='Shows it in the chat'
          style={styles.row}
        >
          <View style={[styles.cover, styles.iconBox, { backgroundColor: colors.raised }]}>
            <Ionicons
              name={voice ? 'mic' : m.attachment?.kind === 'audio' ? 'musical-note' : 'document'}
              size={20}
              color={colors.foreground}
            />
          </View>
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={1}>
              {voice ? 'Voice message' : m.attachment?.name || 'File'}
            </Text>
            <Text style={[styles.rowDetail, { color: colors.mutedForeground }]} numberOfLines={1}>
              {[
                voice ? formatDuration(m.attachment?.durationSec) : formatBytes(m.attachment?.size),
                fromWho,
                formatDay(m.createdAt),
              ].join(' · ')}
            </Text>
          </View>
        </PressableScale>
      );
    },
    [tab, meId, firstName, colors, tile, openMedia, ourSongs.data, collection, conversationId]
  );

  if (!conversation) {
    return (
      <SafeAreaView
        edges={['left', 'right']}
        style={[styles.root, { backgroundColor: colors.background }]}
      >
        <StackHeader title='Chat info' />
        <ActivityIndicator style={styles.loading} color={colors.mutedForeground} />
      </SafeAreaView>
    );
  }

  const header = (
    <View>
      <View style={styles.profile}>
        <Avatar
          name={peerName}
          profilepic={conversation.peer.profilepic ?? undefined}
          size='lg'
          isOnline={isOnline}
        />
        <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
          {peerName}
        </Text>
        {conversation.peer.username ? (
          <Text style={[styles.handle, { color: colors.mutedForeground }]}>
            @{conversation.peer.username}
          </Text>
        ) : null}
        {listening ? (
          <View style={styles.listening}>
            <Ionicons name='headset' size={13} color={colors.mutedForeground} />
            <Text
              style={[styles.handle, styles.listeningText, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {listening}
            </Text>
          </View>
        ) : null}
        {joinable ? (
          <Button size='sm' variant='secondary' onPress={joinTheirRoom} style={styles.joinButton}>
            {`Join ${joinable.name}`}
          </Button>
        ) : null}
      </View>

      <SettingsGroup>
        {blocked ? null : (
          <SettingsRow
            icon='headphones'
            label='Listen together'
            detail={`Start a room and invite ${firstName}`}
            onPress={() => listenTogether(conversation.peer)}
          />
        )}
        <SettingsRow
          icon='shuffle'
          label='Make a Blend'
          detail='A mix of both your tastes'
          onPress={() =>
            router.push({
              pathname: '/blend',
              params: { userId: String(conversation.peer.userid) },
            })
          }
        />
        <SettingsRow
          icon='bell-off'
          label='Mute notifications'
          detail='Messages still arrive, quietly'
          onPress={() => toggleMuted(!muted)}
          trailing={
            <Toggle
              value={muted}
              onValueChange={toggleMuted}
              accessibilityLabel='Mute notifications'
            />
          }
        />
        <SettingsRow
          icon='image'
          label='Save to gallery'
          detail={
            savesToGallery
              ? `${firstName}'s photos go to the SyncVibe album; videos wait for Wi-Fi`
              : 'New photos and videos from this chat'
          }
          onPress={() => void toggleGallery(!savesToGallery)}
          trailing={
            <Toggle
              value={savesToGallery}
              onValueChange={(on) => void toggleGallery(on)}
              accessibilityLabel='Save to gallery'
            />
          }
        />
      </SettingsGroup>

      <View style={styles.tabs}>
        <Segmented
          options={TABS}
          value={tab}
          onChange={setTab}
          accessibilityLabel='What has been shared'
        />
      </View>
      {tab === 'songs' && songList.length > 0 ? (
        <View style={styles.ourSongs}>
          <View style={styles.rowText}>
            <Text style={[styles.ourTitle, { color: colors.foreground }]}>Our songs</Text>
            <Text style={[styles.rowDetail, { color: colors.mutedForeground }]}>
              {songList.length === 1 ? '1 song' : `${songList.length} songs`} you've shared
            </Text>
          </View>
          <Button
            size='sm'
            variant='secondary'
            onPress={collection.shuffle}
            accessibilityLabel='Shuffle our songs'
          >
            Shuffle
          </Button>
          <Button size='sm' onPress={collection.toggle}>
            {collection.playing ? 'Pause' : 'Play'}
          </Button>
        </View>
      ) : null}
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {shared.isFetchingNextPage ? (
        <ActivityIndicator style={styles.more} color={colors.mutedForeground} />
      ) : null}
      <SettingsGroup>
        {blocked ? (
          <SettingsRow
            icon='user-check'
            label={`Unblock ${firstName}`}
            onPress={() =>
              setBlocked(conversationId, false)
                .then(() => toast(`You unblocked ${firstName}`))
                .catch((error: Error) => toast(error.message, { type: 'error' }))
            }
          />
        ) : (
          <SettingsRow
            icon='slash'
            label={`Block ${firstName}`}
            destructive
            onPress={() => setConfirm('block')}
          />
        )}
        <SettingsRow
          icon='trash-2'
          label='Delete chat'
          destructive
          onPress={() => setConfirm('delete')}
        />
      </SettingsGroup>
    </View>
  );

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.root, { backgroundColor: colors.background }]}
    >
      <StackHeader title='Chat info' />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={
          listQuery.isPending ? (
            <ActivityIndicator style={styles.more} color={colors.mutedForeground} />
          ) : (
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>
              {listQuery.isError ? "Couldn't load this. Pull down to try again." : EMPTY[tab]}
            </Text>
          )
        }
        onEndReached={() => {
          if (tab !== 'songs' && shared.hasNextPage && !shared.isFetchingNextPage) {
            void shared.fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.5}
        refreshing={listQuery.isRefetching && !shared.isFetchingNextPage}
        onRefresh={() => void listQuery.refetch()}
        contentContainerStyle={{ paddingBottom: DECK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      />

      <ConfirmSheet
        isVisible={confirm === 'block'}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          setBlocked(conversationId, true)
            .then(() => toast(`You blocked ${firstName}`))
            .catch((error: Error) => toast(error.message, { type: 'error' }))
        }
        icon='slash'
        title={`Block ${peerName}?`}
        description="They won't be able to message or call you, and they won't be told. You can't message them either until you unblock them."
        confirmLabel={`Block ${firstName}`}
        destructive
      />
      <ConfirmSheet
        isVisible={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          clearConversation(conversationId)
            .then(() => {
              toast('Chat deleted');
              router.dismissTo('/chat');
            })
            .catch((error: Error) => toast(error.message, { type: 'error' }))
        }
        icon='trash-2'
        title='Delete this chat?'
        description={`Its messages leave all your devices. ${firstName} keeps their copy and won't be told. A new message brings the chat back.`}
        confirmLabel='Delete for me'
        destructive
      />

      {galleryIndex != null && galleryPhotos.length > 0 ? (
        <ImageGallery
          photos={galleryPhotos}
          initialIndex={Math.min(galleryIndex, galleryPhotos.length - 1)}
          onClose={() => setGalleryIndex(null)}
        />
      ) : null}
      {playing?.attachment?.url ? (
        <VideoViewer
          uri={playing.attachment.url}
          title={playing.senderId === meId ? 'You' : peerName}
          subtitle={formatDay(playing.createdAt)}
          onClose={() => setPlaying(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { marginTop: 80 },
  profile: { alignItems: 'center', gap: 4, paddingTop: 8, paddingBottom: 20 },
  name: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3, marginTop: 10 },
  handle: { fontSize: 14 },
  listening: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, maxWidth: '80%' },
  listeningText: { flexShrink: 1 },
  joinButton: { marginTop: 10 },
  tabs: { paddingHorizontal: SIDE, paddingTop: 20, paddingBottom: 12 },
  gridRow: { flexDirection: 'row', paddingHorizontal: SIDE, marginBottom: GRID_GAP },
  tile: { borderRadius: 6, overflow: 'hidden' },
  videoBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  videoTime: { color: '#fff', fontSize: 11, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SIDE,
    paddingVertical: 8,
  },
  cover: { width: 44, height: 44, borderRadius: 8, overflow: 'hidden' },
  iconBox: { alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, fontWeight: '500' },
  rowDetail: { fontSize: 12.5, marginTop: 2 },
  empty: { fontSize: 14, textAlign: 'center', paddingHorizontal: 32, paddingVertical: 28 },
  more: { paddingVertical: 20 },
  footer: { paddingTop: 16 },
  ourSongs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SIDE,
    paddingBottom: 8,
  },
  ourTitle: { fontSize: 16, fontWeight: '600' },
});
