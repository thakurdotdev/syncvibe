import { useGroupMusic } from '@/context/GroupMusicContext';
import {
  IMAGE_FADE_MS,
  LIST_PRESS_DELAY,
  PRESS_IN,
  ROW_PRESS_SCALE,
  SPRING_PRESS,
} from '@/lib/motion';
import { useTheme } from '@/context/ThemeContext';
import { alpha } from '@/lib/color';
import { usePlayerStore, useSongPlaybackState } from '@/stores/playerStore';
import { Album, Artist, Playlist } from '@/types/music';
import { Song } from '@/types/song';
import { convertToHttps, ensureHttpsForSongUrls } from '@/utils/getHttpsUrls';
import { Ionicons } from '@expo/vector-icons';
import { useTrackProgress } from '@/hooks/useTrackProgress';
import { usePlayerProgress } from '@/hooks/usePlayerProgress';
import { router } from 'expo-router';
import { usePrefetchDetails } from '@/queries/useMusic';
import { memo, default as React, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';
import PressableScale from '@/components/ui/PressableScale';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  clamp,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import NewPlayerDrawer from './NewPlayerDrawer';
import { PlayingBars } from './PlayingBars';
import { useSongPress } from './useSongPress';

interface SongCardProps {
  song: Song;
  onPress?: () => void | Promise<void>;
}

interface AlbumCardProps {
  album: Album;
  onPress?: () => void | Promise<void>;
  onLongPress?: () => void | Promise<void>;
}

interface PlaylistCardProps {
  playlist: Playlist;
  onPress?: () => void | Promise<void>;
  onLongPress?: () => void | Promise<void>;
}

interface ArtistCardProps {
  artist: Artist;
  onPress?: () => void | Promise<void>;
  onLongPress?: () => void | Promise<void>;
}

const formatTime = (time: number) => {
  const minutes = Math.floor(time / 60);
  const seconds = Math.floor(time % 60);
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
};

interface CustomSliderProps {
  value: number;
  maxValue: number;
  onSeek: (value: number) => void;
  trackColor?: string;
  inactiveTrackColor?: string;
  thumbSize?: number;
  trackHeight?: number;
}

export const CustomSlider = ({
  value,
  maxValue,
  onSeek,
  trackColor = '#fff',
  inactiveTrackColor = 'rgba(255, 255, 255, 0.2)',
  thumbSize = 14,
  trackHeight = 4,
}: CustomSliderProps) => {
  const sliderWidth = useSharedValue(0);
  const isDragging = useSharedValue(false);
  const dragFraction = useSharedValue(0);
  const thumbScale = useSharedValue(1);
  const playedFraction = useSharedValue(0);

  useEffect(() => {
    playedFraction.set(maxValue > 0 ? value / maxValue : 0);
  }, [value, maxValue, playedFraction]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [
      { scaleX: clamp(isDragging.get() ? dragFraction.get() : playedFraction.get(), 0, 1) },
    ],
  }));

  const thumbStyle = useAnimatedStyle(() => {
    const fraction = clamp(isDragging.get() ? dragFraction.get() : playedFraction.get(), 0, 1);
    return {
      transform: [
        { translateX: fraction * sliderWidth.get() - thumbSize / 2 },
        { scale: thumbScale.get() },
      ],
    };
  });

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .onStart((event) => {
        isDragging.set(true);
        dragFraction.set(event.x / (sliderWidth.get() || 1));
        thumbScale.set(withTiming(1.2, PRESS_IN));
      })
      .onChange((event) => {
        dragFraction.set(event.x / (sliderWidth.get() || 1));
      })
      .onEnd(() => {
        const fraction = clamp(dragFraction.get(), 0, 1);
        // Stay where the finger left it until the seek's new position comes back.
        playedFraction.set(fraction);
        scheduleOnRN(onSeek, fraction * maxValue);
      })
      .onFinalize(() => {
        isDragging.set(false);
        thumbScale.set(withSpring(1, SPRING_PRESS));
      });

    const tap = Gesture.Tap().onEnd((event) => {
      const fraction = clamp(event.x / (sliderWidth.get() || 1), 0, 1);
      playedFraction.set(fraction);
      scheduleOnRN(onSeek, fraction * maxValue);
    });

    return Gesture.Exclusive(pan, tap);
  }, [dragFraction, isDragging, maxValue, onSeek, playedFraction, sliderWidth, thumbScale]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={{
          width: '100%',
          height: 40,
          justifyContent: 'center',
        }}
        onLayout={(e) => sliderWidth.set(e.nativeEvent.layout.width)}
      >
        <View
          style={{
            height: trackHeight,
            backgroundColor: inactiveTrackColor,
            borderRadius: trackHeight / 2,
            width: '100%',
            overflow: 'hidden',
          }}
        >
          <Animated.View
            style={[
              {
                height: '100%',
                width: '100%',
                backgroundColor: trackColor,
                transformOrigin: 'left',
              },
              fillStyle,
            ]}
          />
        </View>
        <Animated.View
          style={[
            {
              position: 'absolute',
              left: 0,
              width: thumbSize,
              height: thumbSize,
              borderRadius: thumbSize / 2,
              backgroundColor: trackColor,
            },
            thumbStyle,
          ]}
        />
      </View>
    </GestureDetector>
  );
};

interface CardContainerProps {
  children: React.ReactNode;
  onPress?: () => void | Promise<void>;
  onLongPress?: () => void | Promise<void>;
  onPressIn?: () => void;
  width?: number | `${number}%` | 'auto';
  style?: StyleProp<ViewStyle>;
}

export const CardContainer = memo(
  ({ children, onPress, onLongPress, onPressIn, width, style }: CardContainerProps) => {
    // Press feedback runs on the UI thread (no re-render per touch), like every card app-wide.
    return (
      <PressableScale
        onPress={onPress}
        onPressIn={onPressIn}
        onLongPress={onLongPress}
        delayLongPress={350}
        unstable_pressDelay={LIST_PRESS_DELAY}
        style={[{ width: width ?? '100%' }, style]}
      >
        {children}
      </PressableScale>
    );
  }
);

export const SongCard = memo(
  ({
    song,
    disableOnLongPress = false,
    onPress: onPressCallback,
    onRemoveFromPlaylist,
  }: SongCardProps & { disableOnLongPress?: boolean; onRemoveFromPlaylist?: () => void }) => {
    const { isCurrentSong, isPlaying } = useSongPlaybackState(song.id);
    const { colors } = useTheme();

    const [playerDrawerOpen, setPlayerDrawerOpen] = useState(false);

    const handlePress = useCallback(async () => {
      if (onPressCallback) {
        await onPressCallback();
      }

      // Read when pressed, not subscribed to: a long list stays still while the player changes.
      const player = usePlayerStore.getState();
      if (player.currentSong?.id === song.id) player.handlePlayPause();
      else player.playSong(ensureHttpsForSongUrls(song));
    }, [song, onPressCallback]);

    const handleLongPress = useCallback(() => {
      setPlayerDrawerOpen(true);
    }, []);

    return (
      <View style={rowStyles.wrap}>
        <PressableScale
          onPress={handlePress}
          onLongPress={disableOnLongPress ? undefined : handleLongPress}
          delayLongPress={350}
          unstable_pressDelay={LIST_PRESS_DELAY}
          scaleTo={ROW_PRESS_SCALE}
          style={[rowStyles.row, isCurrentSong && { backgroundColor: alpha(colors.primary, 0.08) }]}
        >
          <View
            style={[
              rowStyles.cover,
              { backgroundColor: colors.raised, borderColor: colors.hairline },
            ]}
          >
            <CachedImage
              {...coverProps(coverUrl(song.image, 1))}
              style={rowStyles.coverImage}
              alt='Song cover'
            />
            {isCurrentSong && (
              // On the cover art, so white on a dark scrim whatever the theme.
              <View style={rowStyles.scrim}>
                <Ionicons name={isPlaying ? 'pause' : 'play'} size={18} color='#fff' />
              </View>
            )}
          </View>

          <View style={rowStyles.text}>
            <Text
              style={[
                rowStyles.title,
                { color: isCurrentSong ? colors.primary : colors.foreground },
              ]}
              numberOfLines={1}
            >
              {song.name}
            </Text>
            <Text style={[rowStyles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
              {song.subtitle || song.artist_map?.artists?.[0]?.name}
            </Text>
          </View>

          <View style={rowStyles.trailing}>
            <Ionicons
              name={isCurrentSong ? (isPlaying ? 'pause-circle' : 'play-circle') : 'play-outline'}
              size={22}
              color={isCurrentSong ? colors.primary : colors.mutedForeground}
            />
          </View>
        </PressableScale>

        {playerDrawerOpen && (
          <NewPlayerDrawer
            isVisible={true}
            onClose={() => setPlayerDrawerOpen(false)}
            song={ensureHttpsForSongUrls(song)}
            onRemoveFromPlaylist={onRemoveFromPlaylist}
          />
        )}
      </View>
    );
  }
);

/** Picks a cover whatever shape the API sent it in. Tier 2 is the 500px one, 1 the 150px one. */
const coverUrl = (image: unknown, tier: 0 | 1 | 2 = 2): string | undefined => {
  if (typeof image === 'string') return convertToHttps(image);
  if (!Array.isArray(image)) return undefined;
  const link = image[tier]?.link || image[1]?.link || image[0]?.link;
  return typeof link === 'string' ? convertToHttps(link) : undefined;
};

/** One image view, rounded directly rather than clipped by a wrapper. */
const coverProps = (uri: string | undefined) =>
  ({ source: uri ?? null, transition: IMAGE_FADE_MS }) as const;

const CardText = memo(function CardText({
  title,
  subtitle,
  titleColor,
  subtitleColor,
}: {
  title?: string;
  subtitle?: string;
  titleColor: string;
  subtitleColor: string;
}) {
  return (
    <View style={cardStyles.text}>
      <Text style={[cardStyles.title, { color: titleColor }]} numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={[cardStyles.subtitle, { color: subtitleColor }]} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
});

type CardWidth = { width?: number | `${number}%` };

export const AlbumCard = memo(
  ({ album, width, onPress: customOnPress, onLongPress }: AlbumCardProps & CardWidth) => {
    const { colors } = useTheme();
    const id = album?.album_id || album?.id;

    const handlePress = useCallback(() => {
      if (customOnPress) customOnPress();
      else router.push({ pathname: '/albums', params: { id } });
    }, [id, customOnPress]);
    const prefetch = usePrefetchDetails('album', id);

    if (!album) return null;

    const name = album.name || album.title || '';
    const artistName = typeof album.artist === 'object' ? album.artist?.name : album.artist;

    return (
      <CardContainer
        onPress={handlePress}
        onPressIn={customOnPress ? undefined : prefetch}
        onLongPress={onLongPress}
        width={width}
      >
        <CachedImage
          {...coverProps(coverUrl(album.image))}
          style={[cardStyles.cover, { backgroundColor: colors.raised }]}
          alt={`Album: ${name}`}
        />
        <CardText
          title={name}
          subtitle={artistName || album.subtitle || album.artist_map?.artists?.[0]?.name || 'Album'}
          titleColor={colors.foreground}
          subtitleColor={colors.mutedForeground}
        />
      </CardContainer>
    );
  }
);

export const PlaylistCard = memo(
  ({ playlist, width, onPress: customOnPress, onLongPress }: PlaylistCardProps & CardWidth) => {
    const { colors } = useTheme();
    const id = playlist?.id;

    const handlePress = useCallback(() => {
      if (customOnPress) customOnPress();
      else router.push({ pathname: '/playlists', params: { id } });
    }, [id, customOnPress]);
    const prefetch = usePrefetchDetails('playlist', id);

    if (!playlist?.name || !playlist?.image) return null;

    return (
      <CardContainer
        onPress={handlePress}
        onPressIn={customOnPress ? undefined : prefetch}
        onLongPress={onLongPress}
        width={width}
      >
        <CachedImage
          {...coverProps(coverUrl(playlist.image))}
          style={[cardStyles.cover, { backgroundColor: colors.raised }]}
          alt={`Playlist: ${playlist.name}`}
        />
        <CardText
          title={playlist.name}
          titleColor={colors.foreground}
          subtitleColor={colors.mutedForeground}
        />
      </CardContainer>
    );
  }
);

/** Song: just the cover. Bars in the corner mark the one playing, without hiding its art. */
export const NewSongCard = memo(({ song, width }: SongCardProps & CardWidth) => {
  const { colors } = useTheme();
  const { onPress, onLongPress, isCurrentSong, isPlaying, options } = useSongPress(song);

  if (!song.id) return null;

  return (
    <>
      <CardContainer width={width} onPress={onPress} onLongPress={onLongPress}>
        <View>
          <CachedImage
            {...coverProps(coverUrl(song.image))}
            style={[cardStyles.cover, { backgroundColor: colors.raised }]}
            alt={`Song: ${song.name}`}
          />
          {isCurrentSong && (
            <View style={cardStyles.playing}>
              <PlayingBars color='#fff' active={isPlaying} />
            </View>
          )}
        </View>
        <CardText
          title={song.name}
          subtitle={song.subtitle || song.artist_map?.artists?.[0]?.name || 'Unknown Artist'}
          titleColor={isCurrentSong ? colors.primary : colors.foreground}
          subtitleColor={colors.mutedForeground}
        />
      </CardContainer>
      {options}
    </>
  );
});

/** Artist: a person, so a circle and just their name. */
export const ArtistCard = memo(
  ({ artist, width, onPress: customOnPress, onLongPress }: ArtistCardProps & CardWidth) => {
    const { colors } = useTheme();
    const id = artist?.id;

    const handlePress = useCallback(() => {
      if (customOnPress) customOnPress();
      else router.push({ pathname: '/artist', params: { id } });
    }, [id, customOnPress]);
    const prefetch = usePrefetchDetails('artist', id);

    if (!artist?.name || !artist?.image) return null;

    return (
      <CardContainer
        onPress={handlePress}
        onPressIn={customOnPress ? undefined : prefetch}
        onLongPress={onLongPress}
        width={width}
      >
        <CachedImage
          {...coverProps(coverUrl(artist.image))}
          style={[cardStyles.avatar, { backgroundColor: colors.raised }]}
          alt={`Artist: ${artist.name}`}
        />
        <Text style={[cardStyles.artistName, { color: colors.foreground }]} numberOfLines={1}>
          {artist.name}
        </Text>
      </CardContainer>
    );
  }
);

const rowStyles = StyleSheet.create({
  wrap: { marginVertical: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  cover: {
    width: 46,
    height: 46,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  coverImage: { width: '100%', height: '100%' },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  text: { flex: 1, paddingHorizontal: 12, justifyContent: 'center' },
  title: { fontWeight: '600', fontSize: 14.5, letterSpacing: -0.2 },
  subtitle: { fontSize: 12.5, marginTop: 2 },
  trailing: { paddingRight: 4, justifyContent: 'center' },
});

const cardStyles = StyleSheet.create({
  cover: { width: '100%', aspectRatio: 1, borderRadius: 8 },
  text: { marginTop: 8, gap: 1 },
  title: { fontSize: 13.5, fontWeight: '600', letterSpacing: -0.15, lineHeight: 18 },
  subtitle: { fontSize: 12, lineHeight: 16 },

  playing: {
    position: 'absolute',
    left: 7,
    bottom: 7,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },

  avatar: { width: '100%', aspectRatio: 1, borderRadius: 999 },
  artistName: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.15,
    lineHeight: 17,
    textAlign: 'center',
  },
});

export const ProgressBar = memo(() => {
  const { colors } = useTheme();
  const { position, duration } = usePlayerProgress();

  const progressPercent = duration > 0 ? (position / duration) * 100 : 0;

  return (
    <View
      style={{
        width: '100%',
        overflow: 'hidden',
        borderRadius: 2,
        height: 3,
        backgroundColor: 'transparent',
      }}
    >
      <View
        style={{
          height: '100%',
          width: `${Math.min(100, progressPercent)}%`,
          backgroundColor: colors.primary,
          borderRadius: 2,
        }}
      />
    </View>
  );
});

export const GroupSongControls = memo(() => {
  const { position, duration } = useTrackProgress();
  const { handleSeek } = useGroupMusic();

  return (
    <View className='w-full py-4'>
      <View className='flex-row items-center'>
        <CustomSlider
          value={position}
          maxValue={duration}
          onSeek={handleSeek}
          trackColor='#fff'
          inactiveTrackColor='rgba(127, 127, 127, 0.2)'
          thumbSize={12}
          trackHeight={4}
        />
      </View>
      <View className='flex-row justify-between'>
        <Text style={styles.timeText}>{formatTime(position)}</Text>
        <Text style={styles.timeText}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  timeText: {
    fontSize: 12,
    color: '#6b7280',
    width: 40,
    textAlign: 'center',
  },
  slider: {
    flex: 1,
    height: 40,
  },
  sliderContainer: {
    borderRadius: 8,
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    marginHorizontal: 24,
  },
});
