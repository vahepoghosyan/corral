/**
 * Wire types for the REST API. Dates are ISO strings, message ids are numbers
 * (bigint identity in Postgres, safe below 2^53).
 */
import type { ChatType, MemberRole, PresenceStatus, RoomVisibility } from './enums';

export interface UserDto {
  id: string;
  username: string;
  /**
   * Profile picture version, or null/absent when the user has none (the client then draws
   * the initial). The image is at `/api/users/{id}/avatar?v={avatar}`.
   */
  avatar?: string | null;
}

export interface MeDto extends UserDto {
  email: string;
  createdAt: string;
}

export interface SessionDto {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface ChatSummaryDto {
  id: string;
  type: ChatType;
  /** Room name, or the other participant's username for direct chats. */
  title: string;
  visibility: RoomVisibility | null;
  unreadCount: number;
  /** Set for direct chats. */
  peer?: UserDto & { presence: PresenceStatus };
  /**
   * Direct chats only: set when new messages are not allowed (2.3.6): `banned` after a
   * user-to-user ban, `not_friends` when the two users are no longer friends.
   * History stays readable either way.
   */
  frozen?: 'banned' | 'not_friends';
}

/** Room info for the header, the members panel and Manage Room (2.4.2). */
export interface RoomDetailsDto {
  id: string;
  name: string;
  description: string;
  visibility: RoomVisibility;
  owner: UserDto;
  admins: UserDto[];
  memberCount: number;
  /** The caller's role in the room. */
  myRole: MemberRole;
}

export interface RoomInvitationDto {
  id: string;
  room: { id: string; name: string; description: string };
  inviter: UserDto | null;
  createdAt: string;
}

export interface FriendRequestsDto {
  incoming: FriendRequestDto[];
  outgoing: FriendRequestDto[];
}

export interface RoomCatalogItemDto {
  id: string;
  name: string;
  description: string;
  memberCount: number;
}

export interface ChatMemberDto {
  user: UserDto;
  role: MemberRole;
  presence: PresenceStatus;
}

export interface RoomBanDto {
  user: UserDto;
  bannedBy: UserDto | null;
  createdAt: string;
}

/**
 * (2.6) Images are PNG, JPEG, GIF or WebP, recognised by content (not by name or the
 * browser's MIME type) and shown inline; everything else is a file download.
 */
export interface AttachmentDto {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  isImage: boolean;
  comment: string | null;
  /** Authorized download URL (served through the API, never static). */
  url: string;
}

export interface MessageDto {
  id: number;
  chatId: string;
  author: UserDto | null;
  body: string;
  replyTo: { id: number; author: UserDto | null; body: string } | null;
  attachments: AttachmentDto[];
  createdAt: string;
  editedAt: string | null;
}

/** Keyset page for history: request messages with id < `before`. */
export interface HistoryPage {
  items: MessageDto[];
  /** Pass as `before` to load older messages; null when history is exhausted. */
  nextBefore: number | null;
}

export interface FriendRequestDto {
  id: string;
  from: UserDto;
  to: UserDto;
  message: string | null;
  createdAt: string;
}

export interface ContactDto {
  user: UserDto;
  presence: PresenceStatus;
  /** Existing dialog with this friend, if any (created on first open). */
  directChatId: string | null;
}

export interface HealthDto {
  status: 'ok' | 'degraded';
  instanceId: string;
  checks: { database: boolean; redis: boolean };
  time: string;
}

// ---------------------------------------------------------------- requests

export interface RegisterRequest {
  email: string;
  username: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
  /** "Keep me signed in": persistent cookie instead of a browser-session cookie. */
  remember: boolean;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  password: string;
}

export interface CreateRoomRequest {
  name: string;
  description?: string;
  visibility: RoomVisibility;
}

export type UpdateRoomRequest = Partial<CreateRoomRequest>;

/** Friend request by username (2.3.2), optionally with a message. */
export interface SendFriendRequest {
  username: string;
  message?: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface ApiError {
  statusCode: number;
  message: string | string[];
  error?: string;
}
