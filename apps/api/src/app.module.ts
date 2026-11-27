import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/app-config';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { AttachmentsModule } from './modules/attachments/attachments.module';
import { AuthModule } from './modules/auth/auth.module';
import { ChatsModule } from './modules/chats/chats.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { MessagesModule } from './modules/messages/messages.module';
import { PresenceModule } from './modules/presence/presence.module';
import { SessionsModule } from './modules/sessions/sessions.module';
import { UsersModule } from './modules/users/users.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RedisModule } from './redis/redis.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    // infrastructure (global)
    AppConfigModule,
    DatabaseModule,
    RedisModule,
    StorageModule,
    JobsModule,
    RealtimeModule,
    // features
    AuthModule,
    UsersModule,
    SessionsModule,
    PresenceModule,
    ChatsModule,
    MessagesModule,
    AttachmentsModule,
    ContactsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
