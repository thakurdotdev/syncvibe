import SwipeableModal from '@/components/SwipeableModal';
import { SheetLayout } from '@/components/security/SheetLayout';
import { HeaderOrb } from '@/components/ui/AppHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/context/ToastContext';
import { useUser } from '@/context/UserContext';
import { usePlaylistState } from '@/stores/playerStore';
import type { Song } from '@/types/song';
import useApi from '@/utils/hooks/useApi';
import { router } from 'expo-router';
import { memo, useState } from 'react';

/** The server starts a new playlist with at most this many songs (MAX_COPIED_SONGS). */
const MAX_SONGS = 500;

const songsLabel = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

/**
 * A header button that saves a list (an album, an editor's playlist, an artist's songs, your
 * likes) as a playlist of your own, named in a sheet first. Nothing shows when signed out or
 * when there are no songs.
 */
export const SaveAsPlaylist = memo(function SaveAsPlaylist({
  songs,
  name,
}: {
  songs: Song[];
  /** What the list is called: the new playlist's name until you change it. */
  name: string;
}) {
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  if (!user?.userid || !songs.length) return null;
  return (
    <>
      <HeaderOrb icon='add' label='Save as a playlist' onPress={() => setOpen(true)} />
      <SaveAsPlaylistSheet open={open} onClose={() => setOpen(false)} songs={songs} name={name} />
    </>
  );
});

/** The sheet that names the new playlist and saves it, for any button that opens it. */
export const SaveAsPlaylistSheet = memo(function SaveAsPlaylistSheet({
  open,
  onClose,
  songs,
  name,
}: {
  open: boolean;
  onClose: () => void;
  songs: Song[];
  name: string;
}) {
  const api = useApi();
  const { setUserPlaylist } = usePlaylistState();
  const [title, setTitle] = useState(name);
  const [saving, setSaving] = useState(false);

  // Each opening starts from the list's name.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setTitle(name);
  }

  const count = Math.min(songs.length, MAX_SONGS);
  const close = () => {
    if (!saving) onClose();
  };

  const save = async () => {
    const playlistName = title.trim();
    if (!playlistName || saving) return;
    setSaving(true);
    try {
      const { data } = await api.post('/api/playlist/create', {
        name: playlistName,
        songs: songs.slice(0, MAX_SONGS).map((song) => song.id),
      });
      const id = data?.data?.id;
      const added = Number(data?.added) || 0;
      onClose();
      toast(added ? `Saved “${playlistName}”, ${songsLabel(added)}` : `Saved “${playlistName}”`, {
        type: 'success',
        action: id
          ? {
              label: 'Open',
              onPress: () =>
                router.push({ pathname: '/user-playlist', params: { id: String(id) } }),
            }
          : undefined,
      });
      api
        .get('/api/playlist/get')
        .then(({ data: list }) => list?.data && setUserPlaylist(list.data))
        .catch(() => {});
    } catch (error: any) {
      toast(error.response?.data?.message || "Couldn't save the playlist. Try again.", {
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SwipeableModal isVisible={open} onClose={close} dragAnywhere>
      <SheetLayout
        icon='list'
        title='Save as a playlist'
        description={
          songs.length > MAX_SONGS
            ? `The first ${MAX_SONGS} of these ${songs.length} songs go into a new playlist of your own.`
            : `${songsLabel(count)} ${count === 1 ? 'goes' : 'go'} into a new playlist of your own, to change as you like.`
        }
      >
        <Input
          variant='filled'
          value={title}
          onChangeText={setTitle}
          placeholder='Name your playlist'
          returnKeyType='done'
          onSubmitEditing={save}
          maxLength={100}
          selectTextOnFocus
        />
        <Button size='lg' isLoading={saving} disabled={!title.trim() || saving} onPress={save}>
          Save playlist
        </Button>
        <Button size='lg' variant='ghost' disabled={saving} onPress={close}>
          Cancel
        </Button>
      </SheetLayout>
    </SwipeableModal>
  );
});
