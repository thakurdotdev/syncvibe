import { Playlist } from '@/models';
import { listConversations } from '../../chat/services/conversation.service';
import { loadProfile } from '../../music/services/listener.service';
import { privateRequest } from './privacy.logic';
import type { AgentContext } from './agent.tools';

const label = (value: unknown) =>
  typeof value === 'string' && !privateRequest(value, true) ? value.trim().slice(0, 100) : '';
const labels = (values: unknown) =>
  Array.isArray(values) ? values.slice(0, 20).map(label).filter(Boolean) : [];

// Each request owns its own cache. Never serialize conversation objects, media URLs or account IDs.
export function agentContext(userId: number, input: unknown): AgentContext {
  const state = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  let profile: ReturnType<typeof loadProfile> | undefined;
  let chats: ReturnType<typeof listConversations> | undefined;
  return async (name, args) => {
    switch (name) {
      case 'get_queue':
        return labels(state.queue);
      case 'list_devices':
        return labels(state.devices);
      case 'get_room_state':
        return labels(state.room);
      case 'get_selection':
        return labels(state.selection);
      case 'list_playlists':
        return labels(
          (
            await Playlist.findAll({
              where: { userId },
              attributes: ['name'],
              order: [['createdat', 'DESC']],
              limit: 20,
              raw: true,
            })
          ).map((p) => p.name)
        );
      case 'get_music_preferences': {
        const { taste } = await (profile ??= loadProfile(userId));
        return labels([...taste.languages, ...taste.artists.map((a) => a.name)]);
      }
      case 'get_listening_history': {
        const { listens } = await (profile ??= loadProfile(userId));
        const offset =
          typeof state.offset === 'number' && Math.abs(state.offset) <= 840 ? state.offset : 0;
        const day = (time: number) => Math.floor((time - offset * 60000) / 86400000);
        const today = day(Date.now());
        return labels(
          listens
            .filter(
              (l) =>
                l.playedCount > 0 &&
                (args.daysAgo === undefined ||
                  today - day(new Date(l.lastPlayedAt).getTime()) === args.daysAgo)
            )
            .sort((a, b) => new Date(b.lastPlayedAt).getTime() - new Date(a.lastPlayedAt).getTime())
            .map((l) => l.name + (l.artist ? ' by ' + l.artist : ''))
        );
      }
      case 'search_contacts':
      case 'get_recent_chats': {
        const query = String(args.query ?? '').toLowerCase();
        const recent = (await (chats ??= listConversations(userId)))
          .filter(
            (c) =>
              !c.blocked &&
              !c.archived &&
              c.lastMessageAt &&
              c.lastMessage &&
              c.peer.name.toLowerCase().includes(query)
          )
          .sort((a, b) => Date.parse(b.lastMessageAt!) - Date.parse(a.lastMessageAt!));
        return labels(recent.slice(0, 6).map((c) => c.peer.name));
      }
      default:
        return [];
    }
  };
}
