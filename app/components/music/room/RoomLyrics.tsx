import { prefetchLyrics, useLyrics } from '@/queries/useLyrics';
import { useGroupPlaybackStore } from '@/stores/groupMusic/groupPlaybackStore';
import { useLyricsPrefs } from '@/stores/lyricsPrefsStore';
import { useQueryClient } from '@tanstack/react-query';
import { memo, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { LyricsGlance, PlainLyricsLink } from '../lyrics/LyricsGlance';
import { LyricsSheet } from '../lyrics/LyricsSheet';
import { heardPosition, useLyricsPlayback } from '../lyrics/useLyricsPlayback';
import { ROOM_NOTICE_ENTER } from './roomMotion';

/**
 * The room's song, two lines at a time, under the room's player; everyone's on the same line.
 * Tapping them opens the whole song. Takes no space when the song has no lyrics.
 */
export const RoomLyrics = memo(function RoomLyrics() {
  const client = useQueryClient();
  const lyrics = useLyricsPlayback();
  const songName = useGroupPlaybackStore((s) => s.currentSong?.name);
  const showLyrics = useLyricsPrefs((s) => s.showLyrics);
  const { data } = useLyrics(lyrics.songId, showLyrics);
  const [open, setOpen] = useState(false);
  const glance = showLyrics && (data?.kind === 'synced' || data?.kind === 'plain') ? data : null;

  useEffect(() => {
    if (showLyrics) prefetchLyrics(client, lyrics.nextSongId);
  }, [client, lyrics.nextSongId, showLyrics]);

  return (
    <>
      {glance && (
        <Animated.View entering={ROOM_NOTICE_ENTER} style={styles.root}>
          {glance.kind === 'synced' ? (
            <LyricsGlance
              lines={glance.lines}
              getPosition={heardPosition}
              active
              size='room'
              onOpen={() => setOpen(true)}
            />
          ) : (
            <PlainLyricsLink lyrics={glance} onOpen={() => setOpen(true)} />
          )}
        </Animated.View>
      )}
      <LyricsSheet
        hasHinglish={Boolean(glance?.hinglish?.length)}
        isVisible={open}
        onClose={() => setOpen(false)}
        songId={lyrics.songId}
        nextSongId={lyrics.nextSongId}
        songName={songName}
        onSeek={lyrics.onSeek}
      />
    </>
  );
});

const styles = StyleSheet.create({
  root: { paddingTop: 12, paddingHorizontal: 8, overflow: 'hidden' },
});
