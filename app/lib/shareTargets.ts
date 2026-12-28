import type { Conversation } from '@/stores/chatStore';

const MAX_AGE = 30 * 24 * 60 * 60 * 1000;

const lastActivity = (chat: Conversation) =>
  Date.parse(chat.lastMessageAt ?? chat.lastMessage?.createdAt ?? '');

function eligible(chat: Conversation, now: number) {
  return (
    !chat.blocked &&
    !chat.archived &&
    chat.lastMessage &&
    chat.peer.name.trim() &&
    lastActivity(chat) >= now - MAX_AGE
  );
}

const shortcutId = (owner: number, chat: Conversation) => `chat-${owner}-${chat.id}`;

// Android applies its own mask and BitmapFactory does not decode AVIF on all versions, so request
// a square face-cropped JPEG instead of the app's rounded f_auto Cloudinary transform.
export function shortcutAvatar(profilepic: string | null | undefined): string {
  const url = profilepic?.trim() ?? '';
  if (!url.startsWith('https://')) return '';
  if (url.includes('cloudinary.com')) {
    const marker = '/upload/';
    const index = url.indexOf(marker);
    if (index !== -1) {
      const insertAt = index + marker.length;
      return `${url.slice(0, insertAt)}c_fill,g_face,h_216,w_216/f_jpg/${url.slice(insertAt)}`;
    }
  }
  return url;
}

export function recentTargets(owner: number, chats: Conversation[], now: number) {
  return chats
    .filter((chat) => eligible(chat, now))
    .sort((a, b) => lastActivity(b) - lastActivity(a))
    .slice(0, 4)
    .map((chat) => ({
      id: shortcutId(owner, chat),
      name: chat.peer.name.trim(),
      avatar: shortcutAvatar(chat.peer.profilepic),
    }));
}

// The shortcut extra is supplied by another process. Only resolve it against this account's chats.
export function shortcutChat(owner: number, chats: Conversation[], id: string, now: number) {
  return chats.find((chat) => shortcutId(owner, chat) === id && eligible(chat, now));
}
