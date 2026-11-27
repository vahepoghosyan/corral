import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { PingResult } from '@corral/shared';
import { AppConfig } from '../config/app-config';
import { RealtimeService } from './realtime.service';
import { rooms, type ChatServer, type ChatSocket } from './realtime.types';
import { SocketAuthenticator } from './socket-authenticator';

/**
 * Connection lifecycle. Every socket is authenticated in the handshake from the
 * session cookie (unauthenticated connections get `connect_error: unauthorized`),
 * then joins its `user:` and `session:` rooms. Feature gateways (messages,
 * presence) add their own handlers on the same server.
 */
@WebSocketGateway()
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly config: AppConfig,
    private readonly realtime: RealtimeService,
    private readonly authenticator: SocketAuthenticator,
  ) {}

  afterInit(server: ChatServer) {
    this.realtime.attach(server);
    server.use((socket, next) => {
      this.authenticator.authenticate(socket.handshake.headers.cookie).then(
        (data) => {
          if (!data) return next(new Error('unauthorized'));
          socket.data = data;
          next();
        },
        (err: unknown) => {
          this.logger.error('handshake auth failed', err as Error);
          next(new Error('unavailable'));
        },
      );
    });
  }

  async handleConnection(socket: ChatSocket) {
    await socket.join([rooms.user(socket.data.userId), rooms.session(socket.data.sessionId)]);
  }

  handleDisconnect(socket: ChatSocket) {
    this.logger.debug(`disconnected ${socket.id}`);
  }

  @SubscribeMessage('system:ping')
  ping(@ConnectedSocket() _socket: ChatSocket): { ok: true; data: PingResult } {
    return { ok: true, data: { instanceId: this.config.get('INSTANCE_ID'), serverTime: new Date().toISOString() } };
  }
}
