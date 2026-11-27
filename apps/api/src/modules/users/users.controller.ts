import { Controller, Delete, Get, Param, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { UserDto } from '@corral/shared';
import { Auth, type AuthContext } from '../../common/auth-context';
import { ZodPipe } from '../../common/zod';
import { uuidParam } from '../chats/dto/chats.dto';
import { AvatarsService } from './avatars.service';
import { userSearchQuerySchema } from './dto/users.dto';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(
    private readonly avatars: AvatarsService,
    private readonly users: UsersService,
  ) {}

  /** Username autocomplete: `GET /users?q=al` → up to 8 users, never the caller. */
  @Get()
  search(@Auth() auth: AuthContext, @Query(new ZodPipe(userSearchQuerySchema)) query: { q: string }): Promise<UserDto[]> {
    return query.q ? this.users.search(query.q, auth.userId) : Promise.resolve([]);
  }

  /** Own profile picture: multipart with one `file` field (PNG, JPEG, GIF or WebP). */
  @Put('me/avatar')
  setAvatar(@Auth() auth: AuthContext, @Req() req: Request): Promise<UserDto> {
    return this.avatars.set(auth.userId, req);
  }

  @Delete('me/avatar')
  removeAvatar(@Auth() auth: AuthContext): Promise<UserDto> {
    return this.avatars.remove(auth.userId);
  }

  /**
   * Any signed-in user may see anyone's picture (usernames are public in the app too).
   * Served through this endpoint, never statically; URLs carry `?v=` so they can be cached.
   */
  @Get(':id/avatar')
  async avatar(@Param('id', new ZodPipe(uuidParam)) id: string, @Res() res: Response) {
    const { stream, contentType } = await this.avatars.open(id);
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }
}
