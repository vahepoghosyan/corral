import { Module } from '@nestjs/common';
import { AvatarsService } from './avatars.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

/**
 * User lookup by id/username, account deletion (2.1.5), profile pictures.
 */
@Module({
  controllers: [UsersController],
  providers: [UsersService, AvatarsService],
  exports: [UsersService],
})
export class UsersModule {}
