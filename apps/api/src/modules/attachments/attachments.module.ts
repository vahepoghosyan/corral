import { Module } from '@nestjs/common';
import { ChatsModule } from '../chats/chats.module';
import { AttachmentsController } from './attachments.controller';
import { AttachmentsService } from './attachments.service';

/**
 * Upload and authorized download of files/images (2.6, 3.4) through FileStorage.
 */
@Module({
  imports: [ChatsModule],
  controllers: [AttachmentsController],
  providers: [AttachmentsService],
  exports: [AttachmentsService],
})
export class AttachmentsModule {}
