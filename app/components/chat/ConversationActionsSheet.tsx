import SwipeableModal from '@/components/SwipeableModal';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { setArchived, setMarkedUnread, setMuted, setPinned } from '@/lib/chat';
import { unreadOf, type Conversation } from '@/stores/chatStore';
import React, { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Avatar from './Avatar';
import SheetOption from './SheetOption';

const failed = (error: Error) =>
  toast(error.message || "Couldn't change that. Try again.", { type: 'error' });

/**
 * What you can do with a conversation from the list, by holding it: pin it, mark it read or
 * unread, mute it, archive it. Each takes effect at once; archiving can be undone from its toast.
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
          icon={pinned ? 'pin' : 'pin-outline'}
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
          onPress={() => run((c) => setMuted(c, !muted), muted ? undefined : `Muted ${firstName}`)}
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
});

export default React.memo(ConversationActionsSheet);
