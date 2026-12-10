import type { Timestamp } from 'firebase/firestore';
import coverSaigonImg from '../assets/images/profile_cover_saigon_1796720743046.jpg';
import postCoffeeImg from '../assets/images/post_coffee_morning_1796720743956.jpg';
import postWorkspaceImg from '../assets/images/post_workspace_desk_1796720744300.jpg';

export type PostTopic =
  | 'Cuộc sống'
  | 'Công nghệ'
  | 'Ẩm thực'
  | 'Du lịch'
  | 'Học tập'
  | 'Giải trí';

export type ReactionType = 'like' | 'love' | 'haha' | 'wow';
export type StoryTheme = 'ocean' | 'sunset' | 'forest' | 'plum' | 'slate';
export type NavTab =
  | 'feed'
  | 'explore'
  | 'messages'
  | 'notifications'
  | 'profile'
  | 'operator';

export const APP_OPERATOR = {
  name: 'Phùng Hữu Long',
  role: 'Người điều hành ứng dụng',
  email: 'longanhminh9@gmail.com',
} as const;

export const POST_TOPICS: PostTopic[] = [
  'Cuộc sống',
  'Công nghệ',
  'Ẩm thực',
  'Du lịch',
  'Học tập',
  'Giải trí',
];

export const REACTION_OPTIONS: {
  type: ReactionType;
  emoji: string;
  label: string;
}[] = [
  { type: 'like', emoji: '👍', label: 'Thích' },
  { type: 'love', emoji: '❤️', label: 'Yêu thích' },
  { type: 'haha', emoji: '😂', label: 'Haha' },
  { type: 'wow', emoji: '😮', label: 'Wow' },
];

export const STORY_THEMES: {
  id: StoryTheme;
  label: string;
  bgClass: string;
}[] = [
  { id: 'ocean', label: 'Xanh biển', bgClass: 'from-sky-600 to-blue-700' },
  { id: 'sunset', label: 'Hoàng hôn', bgClass: 'from-orange-500 to-rose-600' },
  { id: 'forest', label: 'Rừng xanh', bgClass: 'from-emerald-600 to-teal-700' },
  { id: 'plum', label: 'Tím mận', bgClass: 'from-indigo-600 to-violet-700' },
  { id: 'slate', label: 'Than chì', bgClass: 'from-slate-700 to-slate-900' },
];

export const DEFAULT_COVER_IMAGE = coverSaigonImg;

export const CURATED_GALLERY = [
  {
    label: 'Cà phê sáng Sài Gòn',
    url: postCoffeeImg,
  },
  {
    label: 'Góc làm việc lập trình',
    url: postWorkspaceImg,
  },
  {
    label: 'Hoàng hôn sông Sài Gòn',
    url: coverSaigonImg,
  },
];

export interface PublicProfile {
  uid: string;
  displayName: string;
  handle: string;
  bio: string;
  location: string;
  work: string;
  avatarUrl: string;
  coverUrl: string;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SharedPostSnapshot {
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  text: string;
  imageUrl: string;
  imageUrls?: string[];
  videoUrl?: string;
  topic: PostTopic;
}

export type PostVisibility = 'public' | 'followers' | 'private';

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  text: string;
  topic: PostTopic;
  mood: string;
  imageUrl: string;
  imageUrls?: string[];
  videoUrl?: string;
  sharedPostId?: string;
  sharedPost?: SharedPostSnapshot;
  pollQuestion?: string;
  pollOptions?: string[];
  visibility: PostVisibility;
  likesCount: number;
  commentsCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PostPollVote {
  voterId: string;
  optionIndex: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PostReaction {
  userId: string;
  userName: string;
  type: ReactionType;
  createdAt?: Timestamp;
}

export interface PostComment {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  text: string;
  parentCommentId?: string;
  replyToUserId?: string;
  replyToName?: string;
  mentions?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Story {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  text: string;
  imageUrl?: string;
  theme: StoryTheme;
  visibility: 'public';
  createdAt?: Timestamp;
}

export interface StoryView {
  viewerId: string;
  viewerName: string;
  viewerAvatar: string;
  viewedAt?: Timestamp;
}

export type NotificationType =
  | 'like'
  | 'comment'
  | 'reply'
  | 'mention'
  | 'follow'
  | 'friend_request'
  | 'friend_accept'
  | 'missed_call';

export interface NotificationItem {
  id: string;
  actorId: string;
  actorName: string;
  actorAvatar: string;
  type: NotificationType;
  postId: string;
  preview: string;
  read: boolean;
  createdAt?: Timestamp;
}

export type FriendRequestStatus = 'pending' | 'accepted';

export interface FriendRequest {
  id: string;
  participants: string[];
  fromId: string;
  fromName: string;
  fromAvatar: string;
  toId: string;
  toName: string;
  toAvatar: string;
  status: FriendRequestStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PresenceRecord {
  uid: string;
  isOnline: boolean;
  typingInConvId: string;
  lastActiveAt?: Timestamp;
}

export interface Conversation {
  id: string;
  participants: string[];
  participantAId: string;
  participantBId: string;
  participantAName: string;
  participantBName: string;
  participantAAvatar: string;
  participantBAvatar: string;
  lastMessage: string;
  lastSenderId: string;
  participantADeliveredAt?: Timestamp;
  participantBDeliveredAt?: Timestamp;
  participantASeenAt?: Timestamp;
  participantBSeenAt?: Timestamp;
  pinnedMessageId?: string;
  pinnedText?: string;
  pinnedSenderName?: string;
  pinnedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ChatMessageType =
  | 'text'
  | 'image'
  | 'audio'
  | 'call_ended'
  | 'call_missed'
  | 'call_declined';

export interface DirectMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  imageUrl?: string;
  audioUrl?: string;
  msgType?: ChatMessageType;
  callDurationSec?: number;
  replyToId?: string;
  replyToSenderName?: string;
  replyToText?: string;
  isRecalled?: boolean;
  isForwarded?: boolean;
  reactions?: Record<string, ReactionType>;
  createdAt?: Timestamp;
}

export interface GroupChat {
  id: string;
  name: string;
  creatorId: string;
  memberIds: string[];
  memberNames: Record<string, string>;
  memberAvatars: Record<string, string>;
  lastMessage: string;
  lastSenderId: string;
  lastSenderName: string;
  seenBy?: Record<string, Timestamp>;
  pinnedMessageId?: string;
  pinnedText?: string;
  pinnedSenderName?: string;
  pinnedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface GroupMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  imageUrl?: string;
  audioUrl?: string;
  msgType?: 'text' | 'image' | 'audio';
  replyToId?: string;
  replyToSenderName?: string;
  replyToText?: string;
  isRecalled?: boolean;
  isForwarded?: boolean;
  reactions?: Record<string, ReactionType>;
  createdAt?: Timestamp;
}

export interface AdminRecord {
  uid: string;
  displayName: string;
  role: 'operator' | 'moderator';
  assignedBy: string;
  createdAt?: Timestamp;
}

export interface BlockedUser {
  targetId: string;
  targetName: string;
  targetAvatar: string;
  createdAt?: Timestamp;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: 'post' | 'story' | 'user' | 'report' | 'admin';
  targetId: string;
  summary: string;
  createdAt?: Timestamp;
}

export interface ContentReport {
  id: string;
  postId: string;
  postPreview: string;
  postAuthorId: string;
  postAuthorName: string;
  reporterId: string;
  reporterName: string;
  reason: string;
  targetType?: 'post' | 'user' | 'comment' | 'story';
  targetId?: string;
  status: 'pending' | 'resolved' | 'dismissed';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CallMode = 'audio' | 'video';
export type CallStatus = 'ringing' | 'connected' | 'ended' | 'declined';

export interface CallSession {
  id: string;
  callerId: string;
  callerName: string;
  callerAvatar: string;
  calleeId: string;
  calleeName: string;
  calleeAvatar: string;
  participants: string[];
  mode: CallMode;
  status: CallStatus;
  offerSdp: string;
  answerSdp: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export function formatTimeAgo(ts?: Timestamp | null): string {
  if (!ts) return 'Vừa xong';
  const dateMs = typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now();
  const diff = Math.max(0, Math.floor((Date.now() - dateMs) / 1000));
  if (diff < 60) return 'Vừa xong';
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  return `${Math.floor(diff / 86400)} ngày trước`;
}

export function isPresenceOnline(presence?: PresenceRecord | null): boolean {
  if (!presence || !presence.isOnline) return false;
  const lastMs = presence.lastActiveAt?.toMillis?.() ?? 0;
  if (!lastMs) return false;
  return Date.now() - lastMs < 95_000;
}

export function formatLastSeenLabel(presence?: PresenceRecord | null): string {
  if (!presence) return '';
  if (isPresenceOnline(presence)) return 'Đang hoạt động';
  if (!presence.lastActiveAt) return '';
  return `Hoạt động ${formatTimeAgo(presence.lastActiveAt).toLowerCase()}`;
}

export function getPostImages(post: {
  imageUrl?: string;
  imageUrls?: string[];
}): string[] {
  if (Array.isArray(post.imageUrls) && post.imageUrls.length > 0) {
    return post.imageUrls.filter((u) => typeof u === 'string' && u.trim().length > 0);
  }
  if (post.imageUrl && post.imageUrl.trim().length > 0) {
    return [post.imageUrl];
  }
  return [];
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (!parts[0]) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export function makeSafeHandle(name: string, uid: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const prefix = normalized.slice(0, 18) || 'user';
  const suffix = uid.slice(0, 5).toLowerCase().replace(/[^a-z0-9]/g, '0');
  return `${prefix}_${suffix}`.slice(0, 40);
}
