import { Module } from '@nestjs/common';
import { ChatsModule } from '../chats/chats.module';
import { PresenceModule } from '../presence/presence.module';
import { UsersModule } from '../users/users.module';
import { ContactsController } from './contacts.controller';
import { ContactsService } from './contacts.service';

/**
 * Friend requests, friendships, user-to-user bans, personal dialogs (2.3, 2.5.1).
 */
@Module({
  imports: [ChatsModule, PresenceModule, UsersModule],
  controllers: [ContactsController],
  providers: [ContactsService],
})
export class ContactsModule {}
