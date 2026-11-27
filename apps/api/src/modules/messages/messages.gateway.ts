import { HttpException, Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { MessageDto } from '@corral/shared';
import { parsePayload } from '../../common/zod';
import type { ChatSocket } from '../../realtime/realtime.types';
import { deleteMessageSchema, editMessageSchema, readSchema, sendMessageSchema } from './dto/messages.dto';
import { MessagesService } from './messages.service';

type AckResult<T> = { ok: true; data: T } | { ok: false; error: string };

@WebSocketGateway()
export class MessagesGateway {
  private readonly logger = new Logger(MessagesGateway.name);

  constructor(private readonly messages: MessagesService) {}

  /** The ack carries the stored message; the sender matches it by `clientId`. */
  @SubscribeMessage('message:send')
  async send(@ConnectedSocket() socket: ChatSocket, @MessageBody() body: unknown): Promise<AckResult<MessageDto>> {
    const p = parsePayload(sendMessageSchema, body);
    if (!p.ok) return p;
    return this.run(() => this.messages.send(socket.data.userId, p.data));
  }

  @SubscribeMessage('message:edit')
  async edit(@ConnectedSocket() socket: ChatSocket, @MessageBody() body: unknown): Promise<AckResult<MessageDto>> {
    const p = parsePayload(editMessageSchema, body);
    if (!p.ok) return p;
    return this.run(() => this.messages.edit(socket.data.userId, p.data.messageId, p.data.body));
  }

  @SubscribeMessage('message:delete')
  async remove(@ConnectedSocket() socket: ChatSocket, @MessageBody() body: unknown): Promise<AckResult<{ messageId: number }>> {
    const p = parsePayload(deleteMessageSchema, body);
    if (!p.ok) return p;
    return this.run(() => this.messages.remove(socket.data.userId, p.data.messageId));
  }

  @SubscribeMessage('chat:read')
  async read(@ConnectedSocket() socket: ChatSocket, @MessageBody() body: unknown) {
    const p = parsePayload(readSchema, body);
    if (!p.ok) return;
    await this.run(() => this.messages.markRead(socket.data.userId, p.data.chatId, p.data.lastReadMessageId));
  }

  private async run<T>(fn: () => Promise<T>): Promise<AckResult<T>> {
    try {
      return { ok: true, data: await fn() };
    } catch (err) {
      if (err instanceof HttpException) return { ok: false, error: err.message };
      this.logger.error(err);
      return { ok: false, error: 'Something went wrong' };
    }
  }
}
