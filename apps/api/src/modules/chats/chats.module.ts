import { Module } from '@nestjs/common';
import { PresenceModule } from '../presence/presence.module';
import { UsersModule } from '../users/users.module';
import { ChatAccessGuard } from './chat-access.guard';
import { ChatPolicy } from './chat.policy';
import { ChatsController } from './chats.controller';
import { ChatsGateway } from './chats.gateway';
import { ChatsService } from './chats.service';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';

/**
 * Rooms and direct chats (2.4, 2.5.1): catalog, create, join/leave, invitations, roles, bans.
 * Owns the permission policy (`ChatPolicy`) and guard reused by messages, contacts and attachments.
 */
@Module({
  imports: [PresenceModule, UsersModule],
  controllers: [ChatsController, RoomsController],
  providers: [ChatPolicy, ChatAccessGuard, ChatsService, RoomsService, ChatsGateway],
  exports: [ChatPolicy, ChatAccessGuard, ChatsService],
})
export class ChatsModule {}
