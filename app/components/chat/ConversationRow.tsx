import { loadThread } from '@/lib/chat';
import { openConversation } from '@/lib/chatScreen';
import { messageStatus, previewOf, type Conversation } from '@/stores/chatStore';
import { memo, useCallback } from 'react';
import ChatListItem from './ChatListItem';

/**
 * One conversation in a list. Memoised with its own tap handlers, so a draft, a typing dot or a
 * new message elsewhere redraws only the rows it changes, not the whole list on coming back.
 */
const ConversationRow = memo(function ConversationRow({
  conversation,
  meId,
  isOnline,
  isTyping,
  draft,
  highlighted = false,
  onLongPress,
}: {
  conversation: Conversation;
  meId: number | null;
  isOnline: boolean;
  isTyping: boolean;
  draft?: string;
  /** Its options are open. */
  highlighted?: boolean;
  /** Holding the row: the conversation's options. */
  onLongPress: (conversation: Conversation) => void;
}) {
  const { id } = conversation;
  const open = useCallback(() => openConversation(id), [id]);
  // Starts loading the messages while the finger is still down.
  const preload = useCallback(() => void loadThread(id), [id]);
  const hold = useCallback(() => onLongPress(conversation), [onLongPress, conversation]);
  const latest = conversation.lastMessage;
  const receipt =
    latest && latest.senderId === meId && latest.type !== 'call'
      ? messageStatus(latest, conversation)
      : undefined;

  return (
    <ChatListItem
      user={conversation.peer}
      lastMessage={previewOf(latest, meId)}
      receipt={receipt}
      updatedAt={conversation.lastMessageAt ?? undefined}
      isOnline={isOnline}
      isTyping={isTyping}
      unreadCount={conversation.unreadCount}
      muted={conversation.muted}
      pinned={Boolean(conversation.pinnedAt)}
      markedUnread={Boolean(conversation.markedUnread)}
      draft={draft}
      highlighted={highlighted}
      onPress={open}
      onPressIn={preload}
      onLongPress={hold}
    />
  );
});

export default ConversationRow;
