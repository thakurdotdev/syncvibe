import assert from 'node:assert/strict';
import { it } from 'node:test';
import { recentTargets, shortcutAvatar, shortcutChat } from './shareTargets.ts';

const now = Date.UTC(2026, 6, 1);
function chat(id, daysAgo, overrides = {}) {
  const createdAt = new Date(now - daysAgo * 86400000).toISOString();
  return {
    id,
    peer: { name: 'Person ' + id },
    lastMessageAt: createdAt,
    lastMessage: { createdAt },
    ...overrides,
  };
}

it('offers the four most recent chats even when an older chat is pinned', () => {
  const chats = [
    chat(5, 8, { pinnedAt: new Date(now).toISOString() }),
    chat(3, 3),
    chat(1, 0, {
      peer: {
        name: 'Person 1',
        profilepic: 'https://res.cloudinary.com/demo/image/upload/v1/avatars/alice.webp',
      },
    }),
    chat(2, 2, {
      peer: { name: 'Person 2', profilepic: 'https://lh3.googleusercontent.com/avatar' },
    }),
    chat(4, 4, { peer: { name: 'Person 4', profilepic: 'http://example.com/avatar.jpg' } }),
  ];
  const shortcuts = recentTargets(42, chats, now);
  assert.deepEqual(
    shortcuts.map((t) => t.id),
    ['chat-42-1', 'chat-42-2', 'chat-42-3', 'chat-42-4']
  );
  assert.deepEqual(
    shortcuts.map((t) => t.avatar),
    [
      'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_216,w_216/f_jpg/v1/avatars/alice.webp',
      'https://lh3.googleusercontent.com/avatar',
      '',
      '',
    ]
  );
  assert.equal(shortcutChat(42, chats, shortcuts[0].id, now), chats[2]);
  assert.equal(shortcutChat(43, chats, shortcuts[0].id, now), undefined);
  assert.equal(shortcutChat(42, chats, 'chat-42-100', now), undefined);
});

it('builds safe HTTPS avatar URLs for shortcuts', () => {
  assert.equal(shortcutAvatar(null), '');
  assert.equal(shortcutAvatar(''), '');
  assert.equal(shortcutAvatar('http://res.cloudinary.com/demo/image/upload/a.jpg'), '');
  assert.equal(
    shortcutAvatar('https://res.cloudinary.com/demo/image/upload/v1/folder/upload/pic.png'),
    'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_216,w_216/f_jpg/v1/folder/upload/pic.png'
  );
  assert.equal(shortcutAvatar('https://example.com/photo.jpg'), 'https://example.com/photo.jpg');
});

it('excludes blocked, archived, empty and inactive chats even when a shortcut is cached', () => {
  const chats = [
    chat(1, 0, { blocked: true }),
    chat(2, 0, { archived: true }),
    chat(3, 0, { lastMessage: null }),
    chat(4, 31),
  ];
  assert.deepEqual(recentTargets(42, chats, now), []);
  for (const c of chats) assert.equal(shortcutChat(42, chats, 'chat-42-' + c.id, now), undefined);
});
