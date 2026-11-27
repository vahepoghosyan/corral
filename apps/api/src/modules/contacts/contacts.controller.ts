import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { ContactDto, FriendRequestsDto, UserDto } from '@corral/shared';
import { Auth, type AuthContext } from '../../common/auth-context';
import { ZodPipe } from '../../common/zod';
import { uuidParam } from '../chats/dto/chats.dto';
import { ContactsService } from './contacts.service';
import { friendRequestSchema, userBanSchema } from './dto/contacts.dto';

const Id = (name: string) => Param(name, new ZodPipe(uuidParam));

/** Contacts (2.3). */
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<ContactDto[]> {
    return this.contacts.list(auth.userId);
  }

  @Get('requests')
  requests(@Auth() auth: AuthContext): Promise<FriendRequestsDto> {
    return this.contacts.requests(auth.userId);
  }

  /** 200, not 201: when the other user already asked us, this accepts their request instead. */
  @Post('requests')
  @HttpCode(200)
  send(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(friendRequestSchema)) body: { username?: string; userId?: string; message?: string },
  ): Promise<{ status: 'sent' | 'accepted' }> {
    return this.contacts.sendRequest(auth.userId, body);
  }

  @Post('requests/:id/accept')
  @HttpCode(204)
  accept(@Auth() auth: AuthContext, @Id('id') id: string) {
    return this.contacts.accept(auth.userId, id);
  }

  @Delete('requests/:id')
  @HttpCode(204)
  dismiss(@Auth() auth: AuthContext, @Id('id') id: string) {
    return this.contacts.dismiss(auth.userId, id);
  }

  @Get('bans')
  bans(@Auth() auth: AuthContext): Promise<UserDto[]> {
    return this.contacts.bans(auth.userId);
  }

  @Post('bans')
  @HttpCode(204)
  ban(@Auth() auth: AuthContext, @Body(new ZodPipe(userBanSchema)) body: { userId: string }) {
    return this.contacts.ban(auth.userId, body.userId);
  }

  @Delete('bans/:userId')
  @HttpCode(204)
  unban(@Auth() auth: AuthContext, @Id('userId') userId: string) {
    return this.contacts.unban(auth.userId, userId);
  }

  @Delete(':userId')
  @HttpCode(204)
  unfriend(@Auth() auth: AuthContext, @Id('userId') userId: string) {
    return this.contacts.unfriend(auth.userId, userId);
  }

  /** Opens (creating on first use) the personal dialog with this user. */
  @Post(':userId/chat')
  @HttpCode(200)
  openDirect(@Auth() auth: AuthContext, @Id('userId') userId: string): Promise<{ chatId: string }> {
    return this.contacts.openDirect(auth.userId, userId);
  }
}
