import { Song } from '@/types/song';

export interface GroupMember {
  /** False while reconnecting, before they count as having left. */
  connected?: boolean;
  groupId: string;
  userId: number;
  userName: string;
  profilePic: string;
}

export interface PendingInvite {
  userId: string;
  userName: string;
  profilePic?: string;
  invitedById: string;
  invitedByName?: string;
  invitedAt: number;
  expiresAt: number;
}

export interface Group {
  id: string;
  name: string;
  createdBy: number | string;
  /** Ids (as strings) of people with the host's control, short of the host's own settings. */
  coHosts?: string[];
  /** Ids (as strings) of people a host muted: they listen but don't chat or react. */
  mutedIds?: string[];
  skipVotes?: SkipVotes | null;
  /** Waiting for a host or co-host to answer. */
  rejoinRequests?: RejoinRequest[];
  /** Invited and not yet answered, so nobody invites the same person twice. */
  pendingInvites?: PendingInvite[];
  qrCode?: string;
  members?: GroupMember[];
  queue?: QueueItem[];
  currentQueueIndex?: number;
  maxMembers?: number;
  features?: {
    realtimeChat?: boolean;
    realtimeSync?: boolean;
  };
  /** Set when the room is kept between sessions: who usually comes, to invite them. */
  savedRoom?: SavedRoomLink | null;
  settings?: {
    maxQueueSize: number;
    allowAnyoneToAdd: boolean;
    autoPlayRecommendations?: boolean;
    /** Who may play, pause, seek, skip and rearrange. Anyone can still add songs. */
    controlMode?: 'everyone' | 'host';
    /** Songs take turns between the people adding them. */
    fairQueue?: boolean;
    /** Listeners' songs wait for the host or a co-host to let them in. */
    approveSongs?: boolean;
  };
}

export interface SavedRoomLink {
  id: number;
  regulars: { userId: string; userName: string; profilePic?: string }[];
}

/** A listener's song waiting for a host's OK. */
export interface SongRequest {
  id: string;
  song: Song;
  requestedBy: { userId: number | string; userName: string; profilePic?: string };
  requestedAt: number;
  next?: boolean;
}

/** Someone a host removed, asking to be let back in. */
export interface RejoinRequest {
  userId: string;
  userName: string;
  profilePic?: string;
  askedAt: number;
  /** Removed while a co-host: only the host can answer. */
  hostOnly: boolean;
}

/** Votes to skip the song playing. */
export interface SkipVotes {
  itemId: string;
  userIds: string[];
  needed: number;
}

export interface QueueItem {
  id: string;
  song: Song;
  addedBy: {
    userId: number | string;
    userName: string;
    profilePic: string;
    isSystem?: boolean;
  };
  addedAt: number;
  status: 'pending' | 'playing' | 'played';
  isAutoRecommended?: boolean;
}

/** Compact copy of the message being replied to (server keeps it bounded). */
export interface ReplyRef {
  id: string;
  senderId?: number | string;
  userName?: string;
  message?: string;
  messageType?: string;
}

export interface Reactor {
  userId: number | string;
  userName?: string;
}

/** emoji → people who reacted with it. Owned by the server; clients replace it wholesale. */
export type MessageReactions = Record<string, Reactor[]>;

export interface Message {
  id: string;
  groupId: string;
  senderId?: number | string;
  profilePic?: string;
  userName?: string;
  message: string;
  messageType?: 'text' | 'gif' | 'sound' | 'activity';
  gifUrl?: string;
  gifPreview?: string;
  gifMp4?: string;
  soundUrl?: string;
  soundName?: string;
  soundId?: string;
  timestamp: number;
  type?: 'text' | 'activity';
  activityType?: string;
  replyTo?: ReplyRef | null;
  reactions?: MessageReactions;
}

export interface ActiveSoundEffect {
  id: string;
  soundName: string;
  soundUrl: string;
  userName: string;
  profilePic?: string;
  senderId?: number | string;
  timestamp: number;
}
