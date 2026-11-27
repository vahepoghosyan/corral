import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import type { HistoryPage } from '@corral/shared';
import { ZodPipe } from '../../common/zod';
import { ChatAccess, ChatAccessGuard } from '../chats/chat-access.guard';
import { uuidParam } from '../chats/dto/chats.dto';
import { historyQuerySchema } from './dto/messages.dto';
import { MessagesService } from './messages.service';

@Controller('chats/:chatId/messages')
@UseGuards(ChatAccessGuard)
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  /** `GET /api/chats/:chatId/messages?before=<id>&limit=50` */
  @Get()
  @ChatAccess('read')
  history(
    @Param('chatId', new ZodPipe(uuidParam)) chatId: string,
    @Query(new ZodPipe(historyQuerySchema)) q: { before?: number; limit: number },
  ): Promise<HistoryPage> {
    return this.messages.history(chatId, q.before, q.limit);
  }
}
