import { CachedImage } from '@/components/ui/CachedImage';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { LIST_PRESS_DELAY } from '@/lib/motion';
import type { ChatMessage, MessageStatus } from '@/stores/chatStore';
import { Pin } from '@/components/ui/icons';
import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { MessageReceipt } from './MessageReceipt';

interface PhotoAlbumBubbleProps {
  messages: ChatMessage[];
  isOwn: boolean;
  status: MessageStatus | null;
  startsGroup: boolean;
  endsGroup: boolean;
  highlightedId: number | null;
  starredIds: Record<number, boolean>;
  pinnedIds: Set<number | null>;
  onOpenMedia: (message: ChatMessage) => void;
  onLongPress: (message: ChatMessage) => void;
}

const GAP = 2;
const WIDTH = 256;
const HALF = (WIDTH - GAP) / 2;
const LONG_PRESS_MS = 300;
const formatTime = (dateString: string) =>
  new Date(dateString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const AlbumTile = ({
  message,
  width,
  height,
  extra = 0,
  onOpenMedia,
  onLongPress,
}: {
  message: ChatMessage;
  width: number;
  height: number;
  extra?: number;
  onOpenMedia: (message: ChatMessage) => void;
  onLongPress: (message: ChatMessage) => void;
}) => {
  const { colors } = useTheme();
  const uri = message.localUrl || message.attachment?.url;
  const sending = message.id == null && message.status === 'sending';
  return (
    <PressableScale
      onPress={() => onOpenMedia(message)}
      onLongPress={() => onLongPress(message)}
      delayLongPress={LONG_PRESS_MS}
      scaleTo={0.98}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='imagebutton'
      accessibilityLabel={extra > 0 ? `Photo and ${extra} more` : 'Photo'}
      style={[styles.tile, { width, height, backgroundColor: colors.raised }]}
    >
      {uri ? <CachedImage source={{ uri }} style={StyleSheet.absoluteFill} /> : null}
      {sending ? (
        <View style={styles.overlay}>
          <ActivityIndicator color='#fff' />
        </View>
      ) : extra > 0 ? (
        <View style={styles.overlay}>
          <Text style={styles.moreText}>{`+${extra}`}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
};

/** 2–10 consecutive captionless photos from the same sender, laid out as one compact grid. */
const PhotoAlbumBubble: React.FC<PhotoAlbumBubbleProps> = ({
  messages,
  isOwn,
  status,
  startsGroup,
  endsGroup,
  highlightedId,
  starredIds,
  pinnedIds,
  onOpenMedia,
  onLongPress,
}) => {
  const { colors } = useTheme();
  const count = messages.length;
  const extra = Math.max(0, count - 4);
  const last = messages[count - 1];
  const highlighted =
    highlightedId != null && messages.some((m) => m.id != null && m.id === highlightedId);
  const anyStarred = messages.some((m) => m.id != null && Boolean(starredIds[m.id]));
  const anyPinned = messages.some((m) => m.id != null && pinnedIds.has(m.id));
  const showMeta = endsGroup || anyStarred || anyPinned || status === 'sending';

  return (
    <View
      style={highlighted ? [styles.highlight, { backgroundColor: `${colors.primary}26` }] : null}
    >
      <View
        style={[
          styles.container,
          isOwn ? styles.own : styles.other,
          { marginTop: startsGroup ? 10 : 2 },
        ]}
      >
        <View style={[styles.grid, { borderColor: colors.hairline }]}>
          {count === 2 ? (
            <View style={styles.row}>
              <AlbumTile
                message={messages[0]}
                width={HALF}
                height={164}
                onOpenMedia={onOpenMedia}
                onLongPress={onLongPress}
              />
              <AlbumTile
                message={messages[1]}
                width={HALF}
                height={164}
                onOpenMedia={onOpenMedia}
                onLongPress={onLongPress}
              />
            </View>
          ) : count === 3 ? (
            <View style={styles.row}>
              <AlbumTile
                message={messages[0]}
                width={140}
                height={202}
                onOpenMedia={onOpenMedia}
                onLongPress={onLongPress}
              />
              <View style={styles.col}>
                <AlbumTile
                  message={messages[1]}
                  width={WIDTH - 140 - GAP}
                  height={100}
                  onOpenMedia={onOpenMedia}
                  onLongPress={onLongPress}
                />
                <AlbumTile
                  message={messages[2]}
                  width={WIDTH - 140 - GAP}
                  height={100}
                  onOpenMedia={onOpenMedia}
                  onLongPress={onLongPress}
                />
              </View>
            </View>
          ) : (
            <View style={styles.col}>
              <View style={styles.row}>
                <AlbumTile
                  message={messages[0]}
                  width={HALF}
                  height={114}
                  onOpenMedia={onOpenMedia}
                  onLongPress={onLongPress}
                />
                <AlbumTile
                  message={messages[1]}
                  width={HALF}
                  height={114}
                  onOpenMedia={onOpenMedia}
                  onLongPress={onLongPress}
                />
              </View>
              <View style={styles.row}>
                <AlbumTile
                  message={messages[2]}
                  width={HALF}
                  height={114}
                  onOpenMedia={onOpenMedia}
                  onLongPress={onLongPress}
                />
                <AlbumTile
                  message={messages[3]}
                  width={HALF}
                  height={114}
                  extra={extra}
                  onOpenMedia={onOpenMedia}
                  onLongPress={onLongPress}
                />
              </View>
            </View>
          )}
        </View>

        {showMeta ? (
          <View style={styles.meta}>
            {anyPinned ? (
              <View style={styles.metaPin} accessibilityLabel='Pinned'>
                <Pin size={11} color={colors.mutedForeground} strokeWidth={2.2} />
              </View>
            ) : null}
            {anyStarred ? (
              <Ionicons
                name='star'
                size={11}
                color={colors.mutedForeground}
                accessibilityLabel='Starred'
              />
            ) : null}
            <Text style={[styles.time, { color: colors.mutedForeground }]}>
              {formatTime(last.createdAt)}
            </Text>
            {isOwn && status ? <MessageReceipt status={status} /> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  highlight: { borderRadius: 16 },
  container: { maxWidth: WIDTH },
  own: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  other: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  grid: {
    width: WIDTH,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: 'row', gap: GAP },
  col: { flexDirection: 'column', gap: GAP },
  tile: { overflow: 'hidden' },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreText: { color: '#fff', fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, paddingHorizontal: 4 },
  metaPin: { transform: [{ rotate: '45deg' }] },
  time: { fontSize: 11, fontVariant: ['tabular-nums'] },
});

export default React.memo(PhotoAlbumBubble);
