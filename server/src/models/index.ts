/**
 * Models barrel export + all association registration.
 *
 * Import this file (instead of individual models) anywhere you need models,
 * so that associations are guaranteed to be set up before any query runs.
 */

// Auth
import User from './auth/user.model';
import Follower from './auth/follower.model';
import LoginLog from './auth/login-log.model';
import OTP from './auth/otp.model';

// Chat
import Conversation from './chat/conversation.model';
import ConversationMember from './chat/conversation-member.model';
import Message from './chat/message.model';
import MessageReaction from './chat/message-reaction.model';
import ChatAttachment from './chat/attachment.model';
import ChatBlock from './chat/block.model';
import ChatPresence from './chat/presence.model';
import ChatStar from './chat/star.model';

// Music
import Song from './music/song.model';
import HistorySong from './music/history-song.model';
import PlayEvent from './music/play-event.model';
import PlaylistSong from './music/playlist-song.model';
import Playlist from './music/playlist.model';
import GroupInvite from './music/group-invite.model';
import GroupSessionHistory from './music/group-session-history.model';
import PlayerSessionRow from './music/player-session.model';
import SongDislike from './music/song-dislike.model';
import SongLike from './music/song-like.model';
import MusicTaste from './music/music-taste.model';
import SongLyrics from './music/song-lyrics.model';
import SavedRoom from './music/saved-room.model';
import ArtistDislike from './music/artist-dislike.model';

// Post
import Post from './post/post.model';
import Comment from './post/comment.model';
import LikeDislike from './post/like-dislike.model';

// Payment
import Plan from './payment/plan.model';
import Payment from './payment/payment.model';
import UserEntitlement from './payment/user-entitlement.model';

// Story
import Story from './story/story.model';
import StoryMusic from './story/story-music.model';

// App Update
import AppUpdate from './app-update.model';
import AppCrashReport from './app-crash-report.model';
import AdminAuditLog from './admin-audit-log.model';

// ─── Conversation ↔ members, messages, reactions ───────────────────────────
Conversation.hasMany(ConversationMember, { foreignKey: 'conversationId', as: 'members' });
ConversationMember.belongsTo(Conversation, { foreignKey: 'conversationId', as: 'conversation' });
ConversationMember.belongsTo(User, { foreignKey: 'userId', targetKey: 'userid', as: 'user' });
Conversation.hasMany(Message, { foreignKey: 'conversationId', as: 'messages' });
Message.belongsTo(Conversation, { foreignKey: 'conversationId', as: 'conversation' });
Message.belongsTo(Message, { foreignKey: 'replyToId', as: 'replyTo' });
Message.hasMany(MessageReaction, { foreignKey: 'messageId', as: 'reactions' });
MessageReaction.belongsTo(Message, { foreignKey: 'messageId', as: 'message' });
ChatAttachment.belongsTo(Conversation, { foreignKey: 'conversationId', as: 'conversation' });
ChatStar.belongsTo(Message, { foreignKey: 'messageId', as: 'message' });

// ─── User ↔ Comment ────────────────────────────────────────────────────────
User.hasMany(Comment, { foreignKey: 'createdby', as: 'comments' });
Comment.belongsTo(User, { foreignKey: 'createdby', as: 'user' });

// ─── User ↔ Post ───────────────────────────────────────────────────────────
User.hasMany(Post, { foreignKey: 'createdby', as: 'posts' });
Post.belongsTo(User, { foreignKey: 'createdby', as: 'user' });

// ─── User ↔ Story ──────────────────────────────────────────────────────────
User.hasMany(Story, { foreignKey: 'createdby', as: 'stories' });
Story.belongsTo(User, { foreignKey: 'createdby', as: 'user' });

// ─── User ↔ Follower (self-referential many-to-many) ───────────────────────
User.belongsToMany(User, {
  through: Follower,
  as: 'followingUsers',
  foreignKey: 'followerid',
  otherKey: 'followid',
});
User.belongsToMany(User, {
  through: Follower,
  as: 'followerUsers',
  foreignKey: 'followid',
  otherKey: 'followerid',
});
User.hasMany(Follower, { foreignKey: 'followerid', as: 'followersList' });
User.hasMany(Follower, { foreignKey: 'followid', as: 'followingList' });
Follower.belongsTo(User, { foreignKey: 'followerid', as: 'followerDetail' });
Follower.belongsTo(User, { foreignKey: 'followid', as: 'followingDetail' });

// ─── User ↔ LoginLog ──────────────────────────────────────────────────────
User.hasMany(LoginLog, { foreignKey: 'userid', as: 'loginLogs' });
LoginLog.belongsTo(User, { foreignKey: 'userid', as: 'user' });

// ─── Song ↔ HistorySong ───────────────────────────────────────────────────
Song.hasMany(HistorySong, { foreignKey: 'songRefId', as: 'historyEntries' });
HistorySong.belongsTo(Song, { foreignKey: 'songRefId', as: 'song' });

// ─── Song ↔ PlayEvent ─────────────────────────────────────────────────────
Song.hasMany(PlayEvent, { foreignKey: 'songRefId', as: 'playEvents' });
PlayEvent.belongsTo(Song, { foreignKey: 'songRefId', as: 'song' });

// ─── Song ↔ SongDislike ───────────────────────────────────────────────────
Song.hasMany(SongDislike, { foreignKey: 'songRefId', as: 'dislikes' });
SongDislike.belongsTo(Song, { foreignKey: 'songRefId', as: 'song' });

// ─── Song ↔ SongLike ──────────────────────────────────────────────────────
Song.hasMany(SongLike, { foreignKey: 'songRefId', as: 'likes' });
SongLike.belongsTo(Song, { foreignKey: 'songRefId', as: 'song' });

// ─── Song ↔ PlaylistSong ──────────────────────────────────────────────────
Song.hasMany(PlaylistSong, { foreignKey: 'songRefId', as: 'playlistEntries' });
PlaylistSong.belongsTo(Song, { foreignKey: 'songRefId', as: 'song' });

// ─── Song ↔ GroupSessionHistory ────────────────────────────────────────────
Song.hasMany(GroupSessionHistory, { foreignKey: 'songRefId', as: 'groupSessionEntries' });
GroupSessionHistory.belongsTo(Song, { foreignKey: 'songRefId', as: 'song' });
GroupSessionHistory.belongsTo(User, {
  foreignKey: 'addedByUserId',
  targetKey: 'userid',
  as: 'addedBy',
});

// ─── User ↔ Payment ───────────────────────────────────────────────────────
User.hasMany(Payment, { foreignKey: 'userid', as: 'payments' });
Payment.belongsTo(User, { foreignKey: 'userid', as: 'user' });

// ─── User ↔ UserEntitlement ───────────────────────────────────────────────
User.hasMany(UserEntitlement, { foreignKey: 'userid', as: 'entitlements' });
UserEntitlement.belongsTo(User, { foreignKey: 'userid', as: 'user' });

// ─── Plan ↔ UserEntitlement ───────────────────────────────────────────────
Plan.hasMany(UserEntitlement, { foreignKey: 'planid', as: 'entitlements' });
UserEntitlement.belongsTo(Plan, { foreignKey: 'planid', as: 'plan' });

// ─── Payment ↔ UserEntitlement ────────────────────────────────────────────
Payment.hasOne(UserEntitlement, { foreignKey: 'paymentid', as: 'entitlement' });
UserEntitlement.belongsTo(Payment, { foreignKey: 'paymentid', as: 'payment' });

// ─── Admin portal ─────────────────────────────────────────────────────────
AdminAuditLog.belongsTo(User, { foreignKey: 'actorId', targetKey: 'userid', as: 'actor' });
AppCrashReport.belongsTo(User, { foreignKey: 'userId', targetKey: 'userid', as: 'user' });

// ─── Re-exports ────────────────────────────────────────────────────────────
export {
  User,
  Follower,
  LoginLog,
  OTP,
  Conversation,
  ConversationMember,
  Message,
  MessageReaction,
  ChatAttachment,
  ChatBlock,
  ChatPresence,
  ChatStar,
  Song,
  HistorySong,
  PlayEvent,
  PlaylistSong,
  Playlist,
  GroupInvite,
  GroupSessionHistory,
  PlayerSessionRow,
  SongDislike,
  SongLike,
  MusicTaste,
  SongLyrics,
  SavedRoom,
  ArtistDislike,
  Post,
  Comment,
  LikeDislike,
  Plan,
  Payment,
  UserEntitlement,
  Story,
  StoryMusic,
  AppUpdate,
  AppCrashReport,
  AdminAuditLog,
};

export type { UserAttributes } from './auth/user.model';
