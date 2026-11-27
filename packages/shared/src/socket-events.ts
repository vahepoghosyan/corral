/**
 * Socket.IO event contract. Both the Nest gateway and the web client are typed
 * against these interfaces, so an event cannot drift between server and client.
 *
 * Naming: `<domain>:<action>`.
 * Socket.IO rooms on the server (see `rooms` in apps/api/src/realtime/realtime.types.ts):
 * `user:<userId>` all tabs of a user, `session:<sessionId>` all tabs of one browser,
 * `chat:<chatId>` all tabs of all members, `chat-presence:<chatId>` tabs that show the chat.
 *
 * Sockets are authenticated in the handshake from the session cookie; an
 * unauthenticated connection fails with `connect_error` "unauthorized".
 */
import type { MessageDto, UserDto } from './dto';
import type { PresenceStatus, TabActivity } from './enums';

export type Ack<T> = (response: { ok: true; data: T } | { ok: false; error: string }) => void;

export interface PingResult {
  instanceId: string;
  serverTime: string;
}

export interface SendMessagePayload {
  chatId: string;
  /** Client-generated id so the sender can match the ack to its optimistic message. */
  clientId: string;
  body: string;
  replyToId?: number;
  /** Uploaded first via POST /api/chats/:chatId/attachments, linked to the message here (2.6). */
  attachments?: { id: string; comment?: string }[];
}

export interface PresenceUpdate {
  userId: string;
  status: PresenceStatus;
}

export interface ChatMembershipChange {
  chatId: string;
  change: 'joined' | 'left' | 'removed' | 'unbanned' | 'deleted' | 'role' | 'updated';
  userId?: string;
}

export interface UnreadUpdate {
  chatId: string;
  unreadCount: number;
}

export interface ClientToServerEvents {
  'system:ping': (ack: Ack<PingResult>) => void;

  /** Sent by each tab on connect and whenever it switches between active and idle. */
  'presence:activity': (state: TabActivity) => void;

  'message:send': (payload: SendMessagePayload, ack: Ack<MessageDto>) => void;
  'message:edit': (payload: { messageId: number; body: string }, ack: Ack<MessageDto>) => void;
  'message:delete': (payload: { messageId: number }, ack: Ack<{ messageId: number }>) => void;

  /** The tab now shows this chat: subscribe it to the members' presence. */
  'chat:open': (payload: { chatId: string }, ack: Ack<null>) => void;
  'chat:close': (payload: { chatId: string }) => void;
  'chat:read': (payload: { chatId: string; lastReadMessageId: number }) => void;
}

export interface ServerToClientEvents {
  /** Batched presence changes. */
  'presence:update': (updates: PresenceUpdate[]) => void;

  'message:new': (message: MessageDto) => void;
  /** A user's public profile changed (profile picture): to their chats, friends and own tabs. */
  'user:updated': (user: UserDto) => void;
  'message:updated': (message: MessageDto) => void;
  'message:deleted': (payload: { chatId: string; messageId: number }) => void;

  'unread:update': (payload: UnreadUpdate) => void;

  /**
   * Membership/permission changes so the client can refetch the affected lists.
   * Sent to the affected user's tabs and to the chat's room. `userId` is the member it is
   * about (absent for room-wide changes: `deleted`, `updated`).
   * `removed` = banned by an admin (2.4.8): the user lost access to the chat.
   */
  'chat:membership': (payload: ChatMembershipChange) => void;
  /** Friends, friend requests or user bans changed for this user. */
  'contacts:changed': () => void;
  /** Room invitations for this user changed (new, accepted, declined). */
  'invitations:changed': () => void;

  /** Server is about to drop this socket (session revoked, account deleted). */
  'session:revoked': () => void;
}
