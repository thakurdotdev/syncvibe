import { useLyricsPrefs } from '@/stores/lyricsPrefsStore';
import { closeFullPlayer } from '@/stores/playerStore';
import { usePlayerControls, usePlaybackState, usePlaylistState } from '@/stores/playerStore';
import { toastRoomAdd, useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { useGroupMusic } from '@/context/GroupMusicContext';
import { mainArtistOf, useDislikeArtist, useDislikeSong } from '@/queries/useMusic';
import { useIsLiked, useToggleLike } from '@/queries/usePersonal';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { useUser } from '@/context/UserContext';
import { startRoomFromMusic } from '@/lib/roomSeed';
import { Song } from '@/types/song';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import PressableScale from '@/components/ui/PressableScale';
import { ROW_PRESS_SCALE } from '@/lib/motion';
import React, { useState } from 'react';
import { StyleSheet, Text, View, Switch } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';
import SwipeableModal from '../SwipeableModal';
import AddToPlaylist from './AddToPlaylist';
import SendToChatSheet from '@/components/chat/SendToChatSheet';
import { sendSong } from '@/lib/chat';
import type { Conversation } from '@/stores/chatStore';
import { SleepTimerSheet } from './player/SleepTimerSheet';
import { sleepTimerLabel, useSleepTimer } from '@/stores/sleepTimerStore';

interface PlayerDrawerProps {
  isVisible: boolean;
  onClose: () => void;
  song: Song;
  fromPlayer?: boolean;
  /** Shown on your own playlist's page; the page asks before removing. */
  onRemoveFromPlaylist?: () => void;
}

function MenuGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View>
      <Text
        accessibilityRole='header'
        style={[styles.groupTitle, { color: colors.mutedForeground }]}
      >
        {title}
      </Text>
      <View style={{ backgroundColor: colors.raised, borderRadius: 16 }}>
        {React.Children.toArray(children).map((child, index) => (
          <View
            key={index}
            style={
              index
                ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline }
                : undefined
            }
          >
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

const OptionRow = ({
  icon,
  label,
  color,
  emphasized,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  color: string;
  emphasized?: boolean;
  onPress: () => void;
}) => (
  <PressableScale scaleTo={ROW_PRESS_SCALE} style={styles.optionRow} onPress={onPress}>
    <View style={styles.iconContainer}>{icon}</View>
    <Text
      style={[styles.optionText, { color }, emphasized && styles.optionTextEmphasized]}
      numberOfLines={1}
    >
      {label}
    </Text>
  </PressableScale>
);

const NewPlayerDrawer: React.FC<PlayerDrawerProps> = ({
  isVisible,
  onClose,
  song,
  fromPlayer = false,
  onRemoveFromPlaylist,
}) => {
  const { colors } = useTheme();
  // Callers unmount this drawer from onClose, so options close it here and let it slide away.
  const [open, setOpen] = useState(isVisible);

  const close = () => setOpen(false);
  const [playlistModal, setPlaylistModal] = useState(false);
  const [sleepSheet, setSleepSheet] = useState(false);
  const [sendSheet, setSendSheet] = useState(false);
  const showLyrics = useLyricsPrefs((s) => s.showLyrics);
  const setShowLyrics = useLyricsPrefs((s) => s.setShowLyrics);
  const sleepLeft = sleepTimerLabel(useSleepTimer());
  const { addToQueue, removeFromQueue } = usePlayerControls();
  const { currentSong } = usePlaybackState();
  const { playlist } = usePlaylistState();
  const currentGroup = useGroupSessionStore((s) => s.currentGroup);
  const { addToQueue: addToGroupQueue, playNext: playNextInGroup } = useGroupMusic();
  const { mutate: dislike } = useDislikeSong();
  const { mutate: dislikeArtist } = useDislikeArtist();
  const mainArtist = mainArtistOf(song);
  const liked = useIsLiked(song.id);
  const toggleLike = useToggleLike();
  const { user } = useUser();
  // From the song that's on (the full player's options), outside a room.
  const canStartRoom = !currentGroup && currentSong?.id === song.id;

  const artistName = song.artist_map?.artists || [{ name: 'Unknown Artist', id: null }];
  const albumArt = song.image?.[2]?.link || song.image?.[1]?.link;

  const handlePress = (id: string, path: string) => {
    close();
    closeFullPlayer();
    router.push({
      pathname: path as any,
      params: { id },
    });
  };

  const paths = {
    artist: '/artist',
    albums: '/albums',
  };

  const isSongInQueue = playlist.some((item) => item.id === song.id);

  const handleAddToQueue = () => {
    if (isSongInQueue) {
      removeFromQueue(song.id);
      toast('Removed from queue');
    } else {
      addToQueue(song);
      toast('Added to queue');
    }
    close();
  };

  const handleSendToMany = (conversations: Conversation[]) => {
    setSendSheet(false);
    close();
    if (conversations.length === 1) {
      const conversation = conversations[0];
      const name = conversation.peer.name.split(' ')[0] || conversation.peer.name;
      sendSong(conversation.id, song)
        .then((result) => {
          if (result === 'sent') toast(`Sent to ${name}`, { type: 'success' });
          else if (result === 'queued') toast(`Sending to ${name} when you're back online`);
          else toast(`Couldn't send it to ${name}. Try again from the chat.`, { type: 'error' });
        })
        .catch(() => toast("Couldn't send the song. Try again.", { type: 'error' }));
      return;
    }
    void Promise.allSettled(conversations.map((c) => sendSong(c.id, song))).then((results) => {
      const ok = results.filter(
        (r) => r.status === 'fulfilled' && (r.value === 'sent' || r.value === 'queued')
      ).length;
      if (ok === conversations.length) toast(`Sent to ${ok} chats`, { type: 'success' });
      else if (ok > 0) toast(`Sent to ${ok} of ${conversations.length} chats`);
      else toast("Couldn't send the song. Try again.", { type: 'error' });
    });
  };

  return (
    <>
      <SwipeableModal
        isVisible={isVisible && open}
        onClose={onClose}
        scrollable
        useScrollView
        maxHeight='92%'
      >
        <View style={styles.container}>
          <View style={styles.headerContainer}>
            <View style={styles.albumArtContainer}>
              <CachedImage source={{ uri: albumArt }} style={styles.albumArt} />
            </View>
            <View style={styles.songInfoContainer}>
              <Text style={[styles.songTitle, { color: colors.foreground }]} numberOfLines={1}>
                {song.name}
              </Text>
              <Text
                style={[styles.artistName, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {artistName?.[0].name}
              </Text>
            </View>
            <PressableScale
              onPress={close}
              accessibilityRole='button'
              accessibilityLabel='Close song options'
              hitSlop={10}
              scaleTo={ROW_PRESS_SCALE}
            >
              <Feather name='x' size={21} color={colors.foreground} />
            </PressableScale>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.optionsContainer}>
            {(fromPlayer || canStartRoom || currentSong?.id !== song.id) && (
              <MenuGroup title='Playback'>
                {fromPlayer && (
                  <View style={styles.optionRow}>
                    <View style={styles.iconContainer}>
                      <Feather name='align-left' size={20} color={colors.foreground} />
                    </View>
                    <Text style={[styles.optionText, { color: colors.foreground }]}>
                      Show lyrics on artwork
                    </Text>
                    <Switch
                      accessibilityLabel='Show lyrics on artwork'
                      value={showLyrics}
                      onValueChange={setShowLyrics}
                      trackColor={{ true: colors.primary, false: colors.border }}
                      thumbColor={colors.card}
                    />
                  </View>
                )}
                {canStartRoom && (
                  <OptionRow
                    icon={<Ionicons name='moon-outline' size={21} color={colors.foreground} />}
                    label={sleepLeft ? `Sleep timer · ${sleepLeft}` : 'Sleep timer'}
                    color={colors.foreground}
                    onPress={() => setSleepSheet(true)}
                  />
                )}

                {currentSong?.id !== song.id && (
                  <OptionRow
                    icon={<MaterialIcons name='queue-music' size={22} color={colors.foreground} />}
                    label={isSongInQueue ? 'Remove from Queue' : 'Add to Queue'}
                    color={colors.foreground}
                    onPress={handleAddToQueue}
                  />
                )}
              </MenuGroup>
            )}
            <MenuGroup title='Library & sharing'>
              {!fromPlayer && user?.userid && (
                <OptionRow
                  icon={
                    <Ionicons
                      name={liked ? 'heart' : 'heart-outline'}
                      size={22}
                      color={colors.foreground}
                    />
                  }
                  label={liked ? 'Remove from Liked Songs' : 'Like'}
                  color={colors.foreground}
                  onPress={() => {
                    toggleLike(song, !liked);
                    close();
                  }}
                />
              )}

              <OptionRow
                icon={<MaterialIcons name='playlist-add' size={22} color={colors.foreground} />}
                label='Add to playlist'
                color={colors.foreground}
                onPress={() => setPlaylistModal(true)}
              />

              {user?.userid && (
                <OptionRow
                  icon={<Feather name='send' size={19} color={colors.foreground} />}
                  label='Send in chat'
                  color={colors.foreground}
                  onPress={() => setSendSheet(true)}
                />
              )}

              {canStartRoom && (
                <OptionRow
                  icon={<Ionicons name='radio-outline' size={22} color={colors.foreground} />}
                  label='Start a room with this song'
                  color={colors.foreground}
                  onPress={() => {
                    close();
                    startRoomFromMusic(user?.name);
                  }}
                />
              )}

              {onRemoveFromPlaylist && (
                <OptionRow
                  icon={<Feather name='trash-2' size={20} color={colors.destructive} />}
                  label='Remove from this Playlist'
                  color={colors.destructive}
                  onPress={() => {
                    close();
                    onRemoveFromPlaylist();
                  }}
                />
              )}
            </MenuGroup>
            {currentGroup && (
              <MenuGroup title='Room'>
                <OptionRow
                  icon={<Ionicons name='people-outline' size={22} color={colors.foreground} />}
                  label='Add to Group Queue'
                  color={colors.foreground}
                  emphasized
                  onPress={() => {
                    addToGroupQueue(song);
                    toastRoomAdd(user?.userid, 'Added to Group Queue');
                    close();
                  }}
                />
                <OptionRow
                  icon={
                    <Ionicons name='play-forward-outline' size={22} color={colors.foreground} />
                  }
                  label='Play Next in Group'
                  color={colors.foreground}
                  emphasized
                  onPress={() => {
                    playNextInGroup(song);
                    toastRoomAdd(user?.userid, 'Playing next in group');
                    close();
                  }}
                />
              </MenuGroup>
            )}
            {(artistName?.[0].id || song?.album_id) && (
              <MenuGroup title='Explore'>
                {artistName?.[0].id && (
                  <OptionRow
                    icon={<Ionicons name='person-outline' size={20} color={colors.foreground} />}
                    label='View artist'
                    color={colors.foreground}
                    onPress={() => handlePress(artistName?.[0].id, paths.artist)}
                  />
                )}

                {song?.album_id && (
                  <OptionRow
                    icon={<Ionicons name='disc-outline' size={20} color={colors.foreground} />}
                    label='View album'
                    color={colors.foreground}
                    onPress={() => handlePress(song.album_id, paths.albums)}
                  />
                )}
              </MenuGroup>
            )}
            <MenuGroup title='Recommendations'>
              <OptionRow
                icon={<Feather name='thumbs-down' size={20} color={colors.foreground} />}
                label="Don't recommend this song"
                color={colors.foreground}
                onPress={() => {
                  dislike(song);
                  close();
                }}
              />

              {user?.userid && mainArtist && (
                <OptionRow
                  icon={<Feather name='user-x' size={20} color={colors.foreground} />}
                  label={`Don't recommend ${mainArtist.name}`}
                  color={colors.foreground}
                  onPress={() => {
                    dislikeArtist(mainArtist);
                    close();
                  }}
                />
              )}
            </MenuGroup>{' '}
          </View>
        </View>
      </SwipeableModal>
      {/* Always rendered (closed, it renders nothing), so a choice lets it slide away. */}
      <SleepTimerSheet
        isVisible={sleepSheet}
        onClose={() => {
          setSleepSheet(false);
          close();
        }}
      />
      <SendToChatSheet
        isVisible={sendSheet}
        onClose={() => {
          setSendSheet(false);
          close();
        }}
        title='Send to…'
        subtitle={song.name}
        onPickMany={handleSendToMany}
      />
      <AddToPlaylist
        dialogOpen={playlistModal}
        setDialogOpen={() => setPlaylistModal(false)}
        song={song}
      />
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 24,
  },
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 10,
  },
  albumArtContainer: {
    width: 52,
    height: 52,
    borderRadius: 8,
    overflow: 'hidden',
  },
  albumArt: {
    width: '100%',
    height: '100%',
  },
  songInfoContainer: {
    flex: 1,
    marginLeft: 16,
  },
  songTitle: {
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 2,
  },
  artistName: {
    fontSize: 13,
  },
  divider: {
    height: 1,
    marginHorizontal: 24,
    marginVertical: 4,
  },
  groupTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 7,
    marginLeft: 4,
  },
  optionsContainer: { gap: 15, paddingHorizontal: 16, paddingVertical: 12 },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  iconContainer: {
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  optionText: { flex: 1, fontSize: 14.5, fontWeight: '500' },
  optionTextEmphasized: {
    fontWeight: '600',
  },
});

export default NewPlayerDrawer;
