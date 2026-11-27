import type { ClientToServerEvents, ServerToClientEvents } from '@corral/shared';
import { io, type Socket } from 'socket.io-client';

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * One socket per tab. Websocket-only to match the server (no sticky sessions needed).
 * Same origin: nginx (or the Vite dev proxy) forwards /socket.io to the API.
 */
export const socket: ChatSocket = io({
  path: '/socket.io',
  transports: ['websocket'],
  withCredentials: true,
  autoConnect: false,
});
