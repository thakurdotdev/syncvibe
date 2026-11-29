import SwipeableModal from '@/components/SwipeableModal';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { clearConversation, setArchived, setMarkedUnread, setMuted, setPinned } from '@/lib/chat';
import { unreadOf, type Conversation } from '@/stores/chatStore';
import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Avatar from './Avatar';
import { Pin, PinOff } from '@/components/ui/icons';
import SheetOption from './SheetOption';

const failed = (error: Error) =>
  toast(error.message || "Couldn't change that. Try again.", { type: 'error' });

/**
 * What you can do with a conversation from the list, by holding it: pin it, mark it read or
 * unread, mute it, archive it, or delete it for yourself (after asking, in the same sheet). Each
 * takes effect at once; archiving can be undone from its toast.
 */
const ConversationActionsSheet = ({
  isVisible,
  conversation,
  onClose,
}: {
  isVisible: boolean;
  /** Kept while the sheet closes, so it doesn't empty as it goes. */
  conversation: Conversation | null;
  onClose: () => void;
}) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const id = conversation?.id;
  const pinned = Boolean(conversation?.pinnedAt);
  const archived = Boolean(conversation?.archived);
  const muted = Boolean(conversation?.muted);
  const unread = conversation ? unreadOf(conversation) > 0 : false;
  const firstName = conversation?.peer.name.split(' ')[0] || 'Chat';
  const [confirming, setConfirming] = useState(false);
  // Each opening starts on the options, not on a question left from last time.
  const [wasVisible, setWasVisible] = useState(isVisible);
  if (wasVisible !== isVisible) {
    setWasVisible(isVisible);
    if (isVisible) setConfirming(false);
  }

  const run = useCallback(
    (action: (conversationId: number) => Promise<void>, done?: string, undo?: () => void) => {
      if (id == null) return;
      onClose();
      action(id)
        .then(() => {
          if (done) toast(done, undo ? { action: { label: 'Undo', onPress: undo } } : undefined);
        })
        .catch(failed);
    },
    [id, onClose]
  );

  return (
    <SwipeableModal isVisible={isVisible && conversation != null} onClose={onClose} dragAnywhere>
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {confirming ? (
          <>
            <Text style={[styles.confirmTitle, { color: colors.foreground }]}>
              Delete this chat?
            </Text>
            <Text style={[styles.confirmText, { color: colors.mutedForeground }]}>
              Its messages leave all your devices. {firstName} keeps their copy and won't be told. A
              new message brings the chat back.
            </Text>
            <SheetOption
              icon='trash-outline'
              text='Delete for me'
              color={colors.destructive}
              onPress={() => run(clearConversation, 'Chat deleted')}
            />
            <SheetOption icon='close-outline' text='Cancel' onPress={onClose} />
          </>
        ) : (
          <>
            <View style={styles.who}>
              <Avatar
                name={conversation?.peer.name}
                profilepic={conversation?.peer.profilepic ?? undefined}
                size='sm'
              />
              <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                {conversation?.peer.name}
              </Text>
            </View>
            <SheetOption
              glyph={pinned ? PinOff : Pin}
              text={pinned ? 'Unpin' : 'Pin to top'}
              onPress={() => run((c) => setPinned(c, !pinned))}
            />
            <SheetOption
              icon={unread ? 'mail-open-outline' : 'mail-unread-outline'}
              text={unread ? 'Mark as read' : 'Mark as unread'}
              onPress={() => run((c) => setMarkedUnread(c, !unread))}
            />
            <SheetOption
              icon={muted ? 'notifications-outline' : 'notifications-off-outline'}
              text={muted ? 'Unmute notifications' : 'Mute notifications'}
              onPress={() =>
                run((c) => setMuted(c, !muted), muted ? undefined : `Muted ${firstName}`)
              }
            />
            <SheetOption
              icon='archive-outline'
              text={archived ? 'Unarchive' : 'Archive'}
              onPress={() =>
                run(
                  (c) => setArchived(c, !archived),
                  archived ? 'Moved back to your chats' : 'Archived',
                  id == null ? undefined : () => void setArchived(id, archived).catch(failed)
                )
              }
            />
            <SheetOption
              icon='trash-outline'
              text='Delete chat'
              color={colors.destructive}
              onPress={() => setConfirming(true)}
            />
          </>
        )}
      </View>
    </SwipeableModal>
  );
};

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: 12, paddingTop: 4 },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  name: { flex: 1, fontSize: 16, fontWeight: '600' },
  confirmTitle: { fontSize: 17, fontWeight: '600', paddingHorizontal: 12, paddingTop: 4 },
  confirmText: {
    fontSize: 14,
    lineHeight: 19,
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 8,
  },
});

export default React.memo(ConversationActionsSheet);
