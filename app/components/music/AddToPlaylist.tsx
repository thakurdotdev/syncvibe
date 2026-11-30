import SwipeableModal, { SheetFlatList } from '@/components/SwipeableModal';
import { Button } from '@/components/ui/button';
import { CachedImage } from '@/components/ui/CachedImage';
import { Input } from '@/components/ui/input';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { ENTER, LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { usePlaylistState } from '@/stores/playerStore';
import { Song } from '@/types/song';
import useApi from '@/utils/hooks/useApi';
import Feather from '@expo/vector-icons/Feather';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Dimensions, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

export interface Playlist {
  id: string;
  name: string;
  image?: any[];
  songCount: number;
}

interface AddToPlaylistProps {
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  song: Song | undefined;
}

/** Search only helps once there are more playlists than fit on screen. */
const SEARCH_FROM = 7;
/** How long the tick shows before the sheet closes by itself. */
const SUCCESS_HOLD_MS = 700;

const coverOf = (images: any[] | undefined) =>
  images?.length ? images[1]?.link || images[0]?.link || '' : '';

const PlaylistRow = ({
  playlist,
  state,
  onPress,
}: {
  playlist: Playlist;
  state: 'idle' | 'adding' | 'added' | 'disabled';
  onPress: (id: string) => void;
}) => {
  const { colors } = useTheme();
  const cover = coverOf(playlist.image);
  const count = Number(playlist.songCount) || 0;
  const tick = useSharedValue(0);
  const tickStyle = useAnimatedStyle(() => ({
    opacity: tick.get(),
    transform: [{ scale: 0.6 + tick.get() * 0.4 }],
  }));

  useEffect(() => {
    tick.set(state === 'added' ? withTiming(1, ENTER) : 0);
  }, [state, tick]);

  return (
    <PressableScale
      onPress={() => onPress(playlist.id)}
      disabled={state !== 'idle'}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='button'
      accessibilityLabel={`Add to ${playlist.name}`}
      style={[styles.row, state === 'disabled' && styles.dimmed]}
    >
      <View style={[styles.cover, { backgroundColor: colors.raised }]}>
        {cover ? (
          <CachedImage source={{ uri: cover }} style={StyleSheet.absoluteFill} />
        ) : (
          <Feather name='music' size={18} color={colors.mutedForeground} />
        )}
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
          {playlist.name}
        </Text>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>
          {count} {count === 1 ? 'song' : 'songs'}
        </Text>
      </View>
      {state === 'adding' ? (
        <ActivityIndicator size='small' color={colors.mutedForeground} />
      ) : state === 'added' ? (
        <Animated.View style={[styles.done, { backgroundColor: colors.primary }, tickStyle]}>
          <Feather name='check' size={16} color={colors.primaryForeground} />
        </Animated.View>
      ) : (
        <Feather name='plus' size={18} color={colors.mutedForeground} />
      )}
    </PressableScale>
  );
};

/**
 * Adds a song to one of your playlists, or to a new one made right here: naming it creates it
 * and adds the song in one go, without a second sheet over this one.
 */
const AddToPlaylist: React.FC<AddToPlaylistProps> = ({ dialogOpen, setDialogOpen, song }) => {
  const { colors } = useTheme();
  const { userPlaylist, setUserPlaylist } = usePlaylistState();
  const api = useApi();

  const [creating, setCreating] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  // Each opening starts fresh.
  const [wasOpen, setWasOpen] = useState(dialogOpen);
  if (dialogOpen !== wasOpen) {
    setWasOpen(dialogOpen);
    if (dialogOpen) {
      setCreating(false);
      setNewPlaylistName('');
      setSearchQuery('');
      setSelectedPlaylistId(null);
      setAdded(false);
    }
  }

  // Once the tick has shown, the sheet closes by itself.
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setDialogOpen(false), ENTER.duration + SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [added, setDialogOpen]);

  const getPlaylists = useCallback(async () => {
    try {
      const { data } = await api.get('/api/playlist/get');
      if (data?.data) setUserPlaylist(data.data);
    } catch (error) {
      console.error('Error fetching playlists:', error);
    }
  }, [api, setUserPlaylist]);

  const addTo = useCallback(
    async (playlistId: string) => {
      if (!playlistId || !song || selectedPlaylistId) return;
      setSelectedPlaylistId(playlistId);
      try {
        const response = await api.post(
          `/api/playlist/add-song`,
          { playlistId, songId: song.id, songData: JSON.stringify(song) },
          { withCredentials: true }
        );
        if (response.status === 201) {
          setAdded(true);
          void getPlaylists();
        } else {
          setSelectedPlaylistId(null);
        }
      } catch (error: any) {
        toast(error.response?.data?.message || "Couldn't add the song. Try again.", {
          type: 'error',
        });
        setSelectedPlaylistId(null);
      }
    },
    [api, song, selectedPlaylistId, getPlaylists]
  );

  const createAndAdd = async () => {
    const name = newPlaylistName.trim();
    if (!name || saving) return;
    setSaving(true);
    try {
      const response = await api.post(`/api/playlist/create`, { name }, { withCredentials: true });
      const created: Playlist | undefined = response.data?.data;
      await getPlaylists();
      setCreating(false);
      setNewPlaylistName('');
      if (created?.id) void addTo(created.id);
    } catch (error: any) {
      toast(error.response?.data?.message || "Couldn't create the playlist. Try again.", {
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const playlists = query
    ? userPlaylist.filter((p: Playlist) => p.name.toLowerCase().includes(query))
    : userPlaylist;

  const stateOf = (id: string) =>
    selectedPlaylistId === id
      ? added
        ? 'added'
        : 'adding'
      : selectedPlaylistId
        ? 'disabled'
        : 'idle';

  const newPlaylist = creating ? (
    <View style={styles.create}>
      <Input
        variant='filled'
        value={newPlaylistName}
        onChangeText={setNewPlaylistName}
        placeholder='Name your playlist'
        returnKeyType='done'
        onSubmitEditing={createAndAdd}
        maxLength={100}
        autoFocus
      />
      <View style={styles.createActions}>
        <Button
          variant='ghost'
          style={styles.flex}
          onPress={() => setCreating(false)}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button
          style={styles.flex}
          onPress={createAndAdd}
          isLoading={saving}
          disabled={!newPlaylistName.trim() || saving}
        >
          Create and add
        </Button>
      </View>
    </View>
  ) : (
    <PressableScale
      onPress={() => setCreating(true)}
      disabled={Boolean(selectedPlaylistId)}
      scaleTo={ROW_PRESS_SCALE}
      accessibilityRole='button'
      style={styles.row}
    >
      <View style={[styles.cover, { backgroundColor: colors.raised }]}>
        <Feather name='plus' size={20} color={colors.foreground} />
      </View>
      <Text style={[styles.name, styles.rowText, { color: colors.foreground }]}>New playlist</Text>
    </PressableScale>
  );

  const height = Dimensions.get('window').height * 0.7;

  return (
    <SwipeableModal
      isVisible={dialogOpen}
      onClose={() => setDialogOpen(false)}
      maxHeight={height}
      style={{ height }}
    >
      <View style={styles.container}>
        <Text style={[styles.title, { color: colors.foreground }]}>Add to playlist</Text>
        {song?.name ? (
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
            {song.name}
          </Text>
        ) : null}

        {userPlaylist.length >= SEARCH_FROM ? (
          <View style={[styles.search, { backgroundColor: colors.raised }]}>
            <Feather name='search' size={15} color={colors.mutedForeground} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder='Find a playlist'
              placeholderTextColor={colors.mutedForeground}
              autoCorrect={false}
              style={[styles.searchInput, { color: colors.foreground }]}
            />
            {searchQuery ? (
              <PressableScale
                onPress={() => setSearchQuery('')}
                hitSlop={10}
                accessibilityRole='button'
                accessibilityLabel='Clear search'
              >
                <Feather name='x' size={15} color={colors.mutedForeground} />
              </PressableScale>
            ) : null}
          </View>
        ) : null}

        <SheetFlatList
          data={playlists}
          keyExtractor={(item: Playlist) => String(item.id)}
          keyboardShouldPersistTaps='handled'
          contentContainerStyle={styles.list}
          ListHeaderComponent={query ? null : newPlaylist}
          ListEmptyComponent={
            query ? (
              <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                No playlist called “{searchQuery.trim()}”
              </Text>
            ) : null
          }
          renderItem={({ item }: { item: Playlist }) => (
            <PlaylistRow playlist={item} state={stateOf(item.id)} onPress={addTo} />
          )}
        />
      </View>
    </SwipeableModal>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, paddingTop: 8 },
  title: { fontSize: 17, fontWeight: '700', paddingHorizontal: 20 },
  subtitle: { fontSize: 13.5, paddingHorizontal: 20, marginTop: 2 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginHorizontal: 16,
    marginTop: 14,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  list: { paddingHorizontal: 8, paddingTop: 8, paddingBottom: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  dimmed: { opacity: 0.45 },
  cover: {
    width: 48,
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600' },
  meta: { fontSize: 13, marginTop: 1 },
  done: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  create: { paddingHorizontal: 12, paddingVertical: 8, gap: 10 },
  createActions: { flexDirection: 'row', gap: 10 },
  empty: { textAlign: 'center', fontSize: 14, marginTop: 40, paddingHorizontal: 24 },
});

export default AddToPlaylist;
