import type { ClientToServerEvents, ServerToClientEvents, TabActivity } from '@corral/shared';
import type { Server, Socket } from 'socket.io';

/** Set by the handshake middleware; every connected socket is authenticated. */
export interface SocketData {
  userId: string;
  sessionId: string;
  /** Last activity this tab reported; re-written to Redis on heartbeat if Redis lost it. */
  activity?: TabActivity;
}

export type ChatServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type ChatSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

/** Socket.IO room names. All fan-out goes through these, never per-member loops. */
export const rooms = {
  /** Every tab of a user. */
  user: (userId: string) => `user:${userId}`,
  /** Every tab of one signed-in browser (for revocation). */
  session: (sessionId: string) => `session:${sessionId}`,
  /** Every tab of every member: messages, membership changes. */
  chat: (chatId: string) => `chat:${chatId}`,
  /** Tabs that currently show the chat: member presence (2.2). */
  chatPresence: (chatId: string) => `chat-presence:${chatId}`,
};
