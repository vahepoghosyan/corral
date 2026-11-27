import { Injectable } from '@nestjs/common';
import type { ChatMembershipChange } from '@corral/shared';
import { rooms, type ChatServer } from './realtime.types';

/**
 * Access to the Socket.IO server for services that emit (messages, presence,
 * sessions). With the Redis adapter every call here reaches all replicas.
 */
@Injectable()
export class RealtimeService {
  private _server: ChatServer | undefined;

  /** Called once by the gateway after the server is created. */
  attach(server: ChatServer) {
    this._server = server;
  }

  get server(): ChatServer {
    if (!this._server) throw new Error('Socket.IO server not initialised yet');
    return this._server;
  }

  /**
   * Announces a membership change to everyone in the chat and to the listed users' tabs
   * (e.g. the member who was removed and is no longer in the chat room). Call after commit.
   */
  membership(change: ChatMembershipChange, alsoToUsers: string[] = []) {
    this.server.to([rooms.chat(change.chatId), ...alsoToUsers.map(rooms.user)]).emit('chat:membership', change);
  }

  /** The user's live tabs start receiving this chat's messages. */
  grantChat(userIds: string[], chatId: string) {
    if (userIds.length) this.server.in(userIds.map(rooms.user)).socketsJoin(rooms.chat(chatId));
  }

  /** (2.4.8) Lost access: the user's live tabs stop receiving the chat's messages and presence at once. */
  revokeChat(userId: string, chatId: string) {
    this.server.in(rooms.user(userId)).socketsLeave([rooms.chat(chatId), rooms.chatPresence(chatId)]);
  }

  /** Room deleted: every tab leaves it. */
  closeChat(chatId: string) {
    this.server.in([rooms.chat(chatId), rooms.chatPresence(chatId)]).socketsLeave([rooms.chat(chatId), rooms.chatPresence(chatId)]);
  }

  /** Notify and drop every socket of the given sessions (sign-out, revocation, password change). */
  revokeSessions(sessionIds: string[]) {
    if (sessionIds.length === 0) return;
    const target = this.server.in(sessionIds.map(rooms.session));
    target.emit('session:revoked');
    target.disconnectSockets(true);
  }
}
