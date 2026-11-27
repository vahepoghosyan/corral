import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { parsePayload } from '../../common/zod';
import type { ChatSocket } from '../../realtime/realtime.types';
import { activitySchema } from './dto/presence.dto';
import { PresenceService } from './presence.service';

/** Each tab reports active/idle; the user's status is derived from all of their tabs (2.2). */
@WebSocketGateway()
export class PresenceGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(PresenceGateway.name);

  constructor(private readonly presence: PresenceService) {}

  async handleConnection(socket: ChatSocket) {
    socket.data.activity = 'active';
    await this.presence.setTab(socket.data.userId, socket.id, 'active').catch((e: Error) => this.logger.error(e.message));
  }

  async handleDisconnect(socket: ChatSocket) {
    if (!socket.data.userId) return;
    await this.presence.removeTab(socket.data.userId, socket.id).catch((e: Error) => this.logger.error(e.message));
  }

  @SubscribeMessage('presence:activity')
  async activity(@ConnectedSocket() socket: ChatSocket, @MessageBody() body: unknown) {
    const p = parsePayload(activitySchema, body);
    if (!p.ok) return;
    socket.data.activity = p.data;
    await this.presence.setTab(socket.data.userId, socket.id, p.data);
  }
}
