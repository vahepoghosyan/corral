import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import type { ChatSummaryDto, CreateRoomRequest, RoomBanDto, RoomDetailsDto, RoomInvitationDto, UpdateRoomRequest } from '@corral/shared';
import { Auth, type AuthContext } from '../../common/auth-context';
import { ZodPipe } from '../../common/zod';
import { banSchema, createRoomSchema, inviteSchema, updateRoomSchema, uuidParam } from './dto/chats.dto';
import { RoomsService } from './rooms.service';

const ChatId = () => Param('chatId', new ZodPipe(uuidParam));
const UserId = () => Param('userId', new ZodPipe(uuidParam));

/**
 * Rooms (2.4). Permissions are decided by `ChatPolicy` inside `RoomsService`
 * (most actions also need the target member, which a guard cannot see).
 */
@Controller()
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Post('rooms')
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(createRoomSchema)) body: CreateRoomRequest): Promise<ChatSummaryDto> {
    return this.rooms.create(auth.userId, body);
  }

  @Get('rooms/:chatId')
  details(@Auth() auth: AuthContext, @ChatId() chatId: string): Promise<RoomDetailsDto> {
    return this.rooms.details(auth.userId, chatId);
  }

  @Patch('rooms/:chatId')
  @HttpCode(204)
  update(@Auth() auth: AuthContext, @ChatId() chatId: string, @Body(new ZodPipe(updateRoomSchema)) body: UpdateRoomRequest) {
    return this.rooms.update(auth.userId, chatId, body);
  }

  @Delete('rooms/:chatId')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @ChatId() chatId: string) {
    return this.rooms.remove(auth.userId, chatId);
  }

  @Post('rooms/:chatId/join')
  @HttpCode(204)
  join(@Auth() auth: AuthContext, @ChatId() chatId: string) {
    return this.rooms.join(auth.userId, chatId);
  }

  @Post('rooms/:chatId/leave')
  @HttpCode(204)
  leave(@Auth() auth: AuthContext, @ChatId() chatId: string) {
    return this.rooms.leave(auth.userId, chatId);
  }

  /** (2.4.8) Removing a member is a ban. */
  @Delete('rooms/:chatId/members/:userId')
  @HttpCode(204)
  removeMember(@Auth() auth: AuthContext, @ChatId() chatId: string, @UserId() userId: string) {
    return this.rooms.ban(auth.userId, chatId, userId);
  }

  @Get('rooms/:chatId/bans')
  bans(@Auth() auth: AuthContext, @ChatId() chatId: string): Promise<RoomBanDto[]> {
    return this.rooms.bans(auth.userId, chatId);
  }

  @Post('rooms/:chatId/bans')
  @HttpCode(204)
  ban(@Auth() auth: AuthContext, @ChatId() chatId: string, @Body(new ZodPipe(banSchema)) body: { userId: string }) {
    return this.rooms.ban(auth.userId, chatId, body.userId);
  }

  @Delete('rooms/:chatId/bans/:userId')
  @HttpCode(204)
  unban(@Auth() auth: AuthContext, @ChatId() chatId: string, @UserId() userId: string) {
    return this.rooms.unban(auth.userId, chatId, userId);
  }

  @Put('rooms/:chatId/admins/:userId')
  @HttpCode(204)
  makeAdmin(@Auth() auth: AuthContext, @ChatId() chatId: string, @UserId() userId: string) {
    return this.rooms.setAdmin(auth.userId, chatId, userId, true);
  }

  @Delete('rooms/:chatId/admins/:userId')
  @HttpCode(204)
  removeAdmin(@Auth() auth: AuthContext, @ChatId() chatId: string, @UserId() userId: string) {
    return this.rooms.setAdmin(auth.userId, chatId, userId, false);
  }

  @Post('rooms/:chatId/invitations')
  @HttpCode(204)
  invite(@Auth() auth: AuthContext, @ChatId() chatId: string, @Body(new ZodPipe(inviteSchema)) body: { username: string }) {
    return this.rooms.invite(auth.userId, chatId, body.username);
  }

  @Get('invitations')
  myInvitations(@Auth() auth: AuthContext): Promise<RoomInvitationDto[]> {
    return this.rooms.myInvitations(auth.userId);
  }

  @Post('invitations/:id/accept')
  accept(@Auth() auth: AuthContext, @Param('id', new ZodPipe(uuidParam)) id: string): Promise<{ chatId: string }> {
    return this.rooms.acceptInvitation(auth.userId, id);
  }

  @Delete('invitations/:id')
  @HttpCode(204)
  decline(@Auth() auth: AuthContext, @Param('id', new ZodPipe(uuidParam)) id: string) {
    return this.rooms.declineInvitation(auth.userId, id);
  }
}
