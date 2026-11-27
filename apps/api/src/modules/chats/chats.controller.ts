import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import type { ChatMemberDto, ChatSummaryDto, RoomCatalogItemDto } from '@corral/shared';
import { Auth, type AuthContext } from '../../common/auth-context';
import { ZodPipe } from '../../common/zod';
import { ChatAccess, ChatAccessGuard } from './chat-access.guard';
import { ChatsService } from './chats.service';
import { catalogQuerySchema, uuidParam } from './dto/chats.dto';

@Controller()
export class ChatsController {
  constructor(private readonly chats: ChatsService) {}

  /** Sidebar: my rooms and dialogs with unread counters (2.7.1). */
  @Get('chats')
  mine(@Auth() auth: AuthContext): Promise<ChatSummaryDto[]> {
    return this.chats.listMine(auth.userId);
  }

  /** (2.4.3) Public catalog with search. */
  @Get('rooms')
  catalog(@Query(new ZodPipe(catalogQuerySchema)) query: { q?: string }): Promise<RoomCatalogItemDto[]> {
    return this.chats.catalog(query.q);
  }

  @Get('chats/:chatId/members')
  @UseGuards(ChatAccessGuard)
  @ChatAccess('read')
  members(@Param('chatId', new ZodPipe(uuidParam)) chatId: string): Promise<ChatMemberDto[]> {
    return this.chats.members(chatId);
  }
}
