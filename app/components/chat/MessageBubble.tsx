import { SoundMessageRow } from '@/components/music/group/SoundMessageRow';
import { MessageReceipt } from './MessageReceipt';
import { SwipeToReply } from '@/components/music/room/chat/SwipeToReply';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { replyLabel } from '@/lib/attachments';
import type { ChatMessage, MessageStatus } from '@/stores/chatStore';
import { Pin } from '@/components/ui/icons';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, { useRef } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import AttachmentView from './AttachmentView';
import RoomInviteCard from './RoomInviteCard';
import SongCard from './SongCard';
import { splitLinks } from '@/lib/links';
import * as WebBrowser from 'expo-web-browser';

interface MessageBubbleProps {
  message: ChatMessage;
  searchTerm?: string;
  isOwn: boolean;
  meId: number | null;
  peerName: string;
  /** Sending, sent, delivered or read: only for the user's own messages. */
  status: MessageStatus | null;
  /** Messages in a row from one person sit together; time shows once, at the end of the run. */
  startsGroup: boolean;
  endsGroup: boolean;
  /** A photo or video was tapped. */
  onOpenMedia: (message: ChatMessage) => void;
  onLongPress: (message: ChatMessage) => void;
  /** Swiped right: reply to it. */
  onReply: (message: ChatMessage) => void;
  /** Its quote was tapped: go to the message it quotes. */
  onJump: (messageId: number) => void;
  /** Just jumped to: tinted for a moment so the eye finds it. */
  highlighted?: boolean;
  /** You starred it: a small star beside the time. */
  starred?: boolean;
  /** Pinned in the chat: a small pin beside the time. */
  pinned?: boolean;
  /** Stops a file that is still uploading. */
  onCancel: (message: ChatMessage) => void;
  onReact: (message: ChatMessage, emoji: string) => void;
  onRetry: (message: ChatMessage) => void;
  /** Bulk selection mode: tapping anywhere on the row toggles its selection. */
  selectMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (message: ChatMessage) => void;
}

/** Formatting a time is slow on the phone, and each bubble's is drawn again and again. */
const times = new Map<string, string>();
const formatTime = (dateString: string) => {
  let time = times.get(dateString);
  if (time == null) {
    if (times.size > 2000) times.clear();
    time = new Date(dateString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    times.set(dateString, time);
  }
  return time;
};

const formatDuration = (seconds = 0) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const LONG_PRESS_MS = 300;
/** Two taps this close together on a message are a double tap: it gets a ❤️. */
const DOUBLE_TAP_MS = 300;
const HEART = '❤️';

/** Links open in the in-app browser, so the chat is one swipe back. */
const openLink = (url: string) => {
  WebBrowser.openBrowserAsync(url).catch(() => {});
};

const callLabel = (message: ChatMessage, isOwn: boolean) => {
  const outcome = message.call?.outcome;
  if (outcome === 'missed') return isOwn ? 'No answer' : 'Missed call';
  if (outcome === 'rejected') return isOwn ? 'Call declined' : 'Declined call';
  return `Video call · ${formatDuration(message.call?.durationSec)}`;
};

const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  searchTerm,
  isOwn,
  meId,
  peerName,
  status,
  startsGroup,
  endsGroup,
  onOpenMedia,
  onLongPress,
  onReply,
  onJump,
  highlighted = false,
  starred = false,
  pinned = false,
  onCancel,
  onReact,
  onRetry,
  selectMode = false,
  isSelected = false,
  onToggleSelect,
}) => {
  const { colors } = useTheme();
  // Before any early return: a hook must run on every render.
  const lastTap = useRef(0);
  const failed = status === 'failed';
  const sending = status === 'sending';
  const highlight = (text: string) =>
    !searchTerm
      ? text
      : text
          .split(new RegExp('(' + searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'iu'))
          .map((piece, index) =>
            index % 2 ? (
              <Text
                key={index}
                style={{
                  textDecorationLine: 'underline',
                  fontWeight: '900',
                  backgroundColor: colors.foreground + '30',
                }}
              >
                {piece}
              </Text>
            ) : (
              piece
            )
          );
  const attachment = message.attachment;
  const reply = message.replyTo;
  // A shared song's text is only for app versions without the card.
  const card = message.type === 'song' && message.song ? message.song : null;
  const roomCard = message.type === 'room' && message.room ? message.room : null;
  const body = card || roomCard ? null : message.body;

  if (message.type === 'call') {
    const missed = message.call?.outcome !== 'completed';
    return (
      <View style={[styles.call, { borderColor: colors.border }]}>
        <MaterialCommunityIcons
          name={missed ? 'phone-missed' : 'video'}
          size={15}
          color={missed ? colors.destructive : colors.mutedForeground}
        />
        <Text style={[styles.callText, { color: colors.foreground }]}>
          {callLabel(message, isOwn)}
        </Text>
        <Text style={[styles.time, { color: colors.mutedForeground }]}>
          {formatTime(message.createdAt)}
        </Text>
      </View>
    );
  }

  // The corners facing the same person's other messages tuck in, joining the run up.
  const corners = isOwn
    ? {
        borderTopRightRadius: startsGroup ? RADIUS : TUCKED,
        borderBottomRightRadius: endsGroup ? RADIUS : TUCKED,
      }
    : {
        borderTopLeftRadius: startsGroup ? RADIUS : TUCKED,
        borderBottomLeftRadius: endsGroup ? RADIUS : TUCKED,
      };

  const openActions = () => onLongPress(message);
  // A second tap soon after the first hearts it; a heart already there from you stays.
  const handleTap = () => {
    const now = Date.now();
    if (now - lastTap.current > DOUBLE_TAP_MS) {
      lastTap.current = now;
      return;
    }
    lastTap.current = 0;
    if (message.id == null || meId == null) return;
    const mine = message.reactions.find((r) => r.userIds.includes(meId))?.emoji;
    if (mine !== HEART) onReact(message, HEART);
  };
  const textColor = isOwn ? colors.primaryForeground : colors.foreground;
  const showMeta =
    (endsGroup || Boolean(message.editedAt) || sending || starred || pinned) && !failed;

  const canSelect = selectMode && message.id != null;

  const row = (
    <View
      style={[
        highlighted ? [styles.highlight, { backgroundColor: `${colors.primary}26` }] : null,
        isSelected ? [styles.highlight, { backgroundColor: `${colors.primary}18` }] : null,
        selectMode ? styles.selectRow : null,
      ]}
    >
      {selectMode ? (
        <View
          style={[
            styles.selectCheck,
            canSelect
              ? isSelected
                ? { backgroundColor: colors.primary, borderColor: colors.primary }
                : { borderColor: colors.border }
              : styles.selectHidden,
          ]}
        >
          {isSelected ? (
            <Ionicons name='checkmark' size={13} color={colors.primaryForeground} />
          ) : null}
        </View>
      ) : null}
      <View
        pointerEvents={selectMode ? 'none' : 'auto'}
        style={[
          styles.container,
          selectMode ? styles.selectContainer : null,
          isOwn ? styles.own : styles.other,
          { marginTop: startsGroup ? 10 : 2 },
        ]}
      >
        {message.forwarded ? (
          <View style={styles.forwarded} accessibilityLabel='Forwarded'>
            <Ionicons name='arrow-redo' size={12} color={colors.mutedForeground} />
            <Text style={[styles.forwardedText, { color: colors.mutedForeground }]}>Forwarded</Text>
          </View>
        ) : null}
        {card ? (
          <SongCard message={message} isOwn={isOwn} corners={corners} onLongPress={openActions} />
        ) : null}
        {roomCard ? (
          <RoomInviteCard
            message={message}
            isOwn={isOwn}
            corners={corners}
            onLongPress={openActions}
          />
        ) : null}
        {attachment ? (
          <AttachmentView
            message={message}
            isOwn={isOwn}
            sending={sending}
            corners={corners}
            onOpenMedia={onOpenMedia}
            onLongPress={openActions}
            onCancel={onCancel}
          />
        ) : null}

        {body || reply ? (
          <PressableScale
            onPress={handleTap}
            onLongPress={openActions}
            delayLongPress={LONG_PRESS_MS}
            scaleTo={ROW_PRESS_SCALE}
            unstable_pressDelay={LIST_PRESS_DELAY}
            accessibilityHint='Hold for options, swipe right to reply'
            style={[
              styles.bubble,
              corners,
              { backgroundColor: isOwn ? colors.primary : colors.raised },
              attachment || card || roomCard ? styles.afterImage : null,
            ]}
          >
            {reply ? (
              <PressableScale
                onPress={() => !reply.deleted && onJump(reply.id)}
                onLongPress={openActions}
                delayLongPress={LONG_PRESS_MS}
                scaleTo={ROW_PRESS_SCALE}
                unstable_pressDelay={LIST_PRESS_DELAY}
                disabled={reply.deleted}
                accessibilityRole='button'
                accessibilityLabel={`Reply to ${reply.senderId === meId ? 'you' : peerName}: ${
                  reply.deleted ? 'deleted message' : replyLabel(reply)
                }. Tap to see it`}
                style={[styles.reply, { borderLeftColor: textColor }]}
              >
                <Text style={[styles.replyAuthor, { color: textColor }]} numberOfLines={1}>
                  {reply.senderId === meId ? 'You' : peerName}
                </Text>
                <Text
                  style={[
                    styles.replyText,
                    { color: textColor },
                    reply.deleted ? styles.italic : null,
                  ]}
                  numberOfLines={2}
                >
                  {reply.deleted ? 'Deleted message' : replyLabel(reply)}
                </Text>
              </PressableScale>
            ) : null}
            {message.sound ? (
              <SoundMessageRow
                title={highlight(message.sound.name)}
                msg={{ soundName: message.sound.name, soundUrl: message.sound.url }}
                isOwn={isOwn}
              />
            ) : body ? (
              <Text style={[styles.text, { color: textColor }]}>
                {splitLinks(body).map((part, i) =>
                  part.url ? (
                    <Text
                      key={i}
                      onPress={() => openLink(part.url!)}
                      onLongPress={openActions}
                      accessibilityRole='link'
                      style={styles.link}
                    >
                      {highlight(part.text)}
                    </Text>
                  ) : (
                    highlight(part.text)
                  )
                )}
              </Text>
            ) : null}
            {message.link ? (
              <PressableScale
                onPress={() => openLink(message.link!.url)}
                onLongPress={openActions}
                delayLongPress={LONG_PRESS_MS}
                scaleTo={ROW_PRESS_SCALE}
                unstable_pressDelay={LIST_PRESS_DELAY}
                accessibilityRole='link'
                accessibilityLabel={`${message.link.title ?? message.link.siteName}, on ${message.link.siteName}`}
                style={[styles.preview, { borderLeftColor: textColor }]}
              >
                <Text style={[styles.previewSite, { color: textColor }]} numberOfLines={1}>
                  {message.link.siteName}
                </Text>
                {message.link.title ? (
                  <Text style={[styles.previewTitle, { color: textColor }]} numberOfLines={2}>
                    {message.link.title}
                  </Text>
                ) : null}
                {message.link.description ? (
                  <Text style={[styles.previewText, { color: textColor }]} numberOfLines={2}>
                    {message.link.description}
                  </Text>
                ) : null}
              </PressableScale>
            ) : null}
          </PressableScale>
        ) : null}

        {message.reactions.length > 0 ? (
          <View style={styles.reactions}>
            {message.reactions.map(({ emoji, userIds }) => {
              const mine = meId != null && userIds.includes(meId);
              return (
                <PressableScale
                  key={emoji}
                  onPress={() => onReact(message, emoji)}
                  hitSlop={6}
                  accessibilityRole='button'
                  accessibilityLabel={`${emoji} ${userIds.length}${mine ? ', including you' : ''}`}
                  style={[
                    styles.reaction,
                    {
                      backgroundColor: colors.raised,
                      borderColor: mine ? colors.foreground : colors.border,
                    },
                  ]}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                  {userIds.length > 1 ? (
                    <Text style={[styles.reactionCount, { color: colors.foreground }]}>
                      {userIds.length}
                    </Text>
                  ) : null}
                </PressableScale>
              );
            })}
          </View>
        ) : null}

        {showMeta ? (
          <View style={styles.meta}>
            {pinned ? (
              <View accessibilityLabel='Pinned' style={styles.metaPin}>
                <Pin size={11} color={colors.mutedForeground} strokeWidth={2.2} />
              </View>
            ) : null}
            {starred ? (
              <Ionicons
                name='star'
                size={11}
                color={colors.mutedForeground}
                accessibilityLabel='Starred'
              />
            ) : null}
            {message.editedAt ? (
              <Text style={[styles.time, { color: colors.mutedForeground }]}>Edited ·</Text>
            ) : null}
            <Text style={[styles.time, { color: colors.mutedForeground }]}>
              {formatTime(message.createdAt)}
            </Text>
            {isOwn && status ? <MessageReceipt status={status} /> : null}
          </View>
        ) : null}

        {failed ? (
          <PressableScale
            onPress={() => onRetry(message)}
            hitSlop={8}
            accessibilityRole='button'
            style={styles.meta}
          >
            <MaterialCommunityIcons name='alert-circle' size={14} color={colors.destructive} />
            <Text style={[styles.failed, { color: colors.destructive }]}>
              {message.error || 'Not sent'}. Tap to retry
            </Text>
          </PressableScale>
        ) : null}
      </View>
    </View>
  );

  if (selectMode) {
    return (
      <Pressable
        disabled={!canSelect}
        onPress={() => canSelect && onToggleSelect?.(message)}
        accessibilityRole='checkbox'
        accessibilityState={{ checked: isSelected, disabled: !canSelect }}
      >
        {row}
      </Pressable>
    );
  }

  return (
    // Only a message the server has can be quoted.
    <SwipeToReply onReply={() => onReply(message)} enabled={message.id != null}>
      {row}
    </SwipeToReply>
  );
};

const RADIUS = 18;
const TUCKED = 6;

const styles = StyleSheet.create({
  metaPin: { transform: [{ rotate: '45deg' }] },
  container: { maxWidth: '80%' },
  selectRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  selectContainer: { flex: 1, maxWidth: undefined },
  selectCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  selectHidden: { opacity: 0 },
  highlight: { borderRadius: 12 },
  forwarded: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 3,
    paddingHorizontal: 4,
  },
  forwardedText: { fontSize: 12, fontStyle: 'italic' },
  link: { textDecorationLine: 'underline' },
  preview: { borderLeftWidth: 2, paddingLeft: 8, marginTop: 6, opacity: 0.9, maxWidth: 260 },
  previewSite: { fontSize: 11, fontWeight: '700', opacity: 0.75 },
  previewTitle: { fontSize: 14, fontWeight: '600', marginTop: 1 },
  previewText: { fontSize: 13, lineHeight: 17, marginTop: 1, opacity: 0.85 },
  own: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  other: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  bubble: { borderRadius: RADIUS, paddingHorizontal: 13, paddingVertical: 8 },
  afterImage: { marginTop: 2 },
  text: { fontSize: 15.5, lineHeight: 21 },
  reply: { borderLeftWidth: 2, paddingLeft: 8, marginBottom: 4, opacity: 0.8 },
  replyAuthor: { fontSize: 12, fontWeight: '700' },
  replyText: { fontSize: 13, lineHeight: 17 },
  italic: { fontStyle: 'italic' },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  reaction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 26,
    paddingHorizontal: 8,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  reactionEmoji: { fontSize: 13 },
  reactionCount: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, paddingHorizontal: 4 },
  time: { fontSize: 11, fontVariant: ['tabular-nums'] },
  failed: { fontSize: 12, fontWeight: '600' },
  call: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
  },
  callText: { fontSize: 13, fontWeight: '500' },
});

export default React.memo(MessageBubble);
