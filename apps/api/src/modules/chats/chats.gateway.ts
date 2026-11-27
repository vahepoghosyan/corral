import { HttpException } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { parsePayload } from '../../common/zod';
import { rooms, type ChatSocket } from '../../realtime/realtime.types';
import { ChatPolicy } from './chat.policy';
import { ChatsService } from './chats.service';
import { chatIdPayload } from './dto/chats.dto';

@WebSocketGateway()
export class ChatsGateway implements OnGatewayConnection {
  constructor(
    private readonly chats: ChatsService,
    private readonly policy: ChatPolicy,
  ) {}

  /** Each tab receives messages for every chat the user is in (unread counters stay live). */
  async handleConnection(socket: ChatSocket) {
    const ids = await this.chats.chatIdsFor(socket.data.userId);
    if (ids.length) await socket.join(ids.map(rooms.chat));
  }

  /** The tab shows this chat now: it gets the members' presence (2.2) until it closes it. */
  @SubscribeMessage('chat:open')
  async open(@ConnectedSocket() socket: ChatSocket, @MessageBody() body: unknown) {
    const p = parsePayload(chatIdPayload, body);
    if (!p.ok) return p;
    try {
      await this.policy.assert(socket.data.userId, p.data.chatId, 'read');
    } catch (err) {
      return { ok: false, error: err instanceof HttpException ? err.message : 'Failed' };
    }
    await socket.join(rooms.chatPresence(p.data.chatId));
    return { ok: true, data: null };
  }

  @SubscribeMessage('chat:close')
  async close(@ConnectedSocket() socket: ChatSocket, @MessageBody() body: unknown) {
    const p = parsePayload(chatIdPayload, body);
    if (p.ok) await socket.leave(rooms.chatPresence(p.data.chatId));
  }
}
