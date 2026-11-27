import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe } from '@nestjs/common';
import type { SessionDto } from '@corral/shared';
import { Auth, type AuthContext } from '../../common/auth-context';
import { SessionsService } from './sessions.service';

/** Active sessions screen (2.2.4). */
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<SessionDto[]> {
    return this.sessions.list(auth);
  }

  /** Sign out every browser except this one. */
  @Delete()
  @HttpCode(200)
  async revokeOthers(@Auth() auth: AuthContext): Promise<{ revoked: number }> {
    return { revoked: await this.sessions.revokeOthers(auth.userId, auth.sessionId) };
  }

  @Delete(':id')
  @HttpCode(204)
  revoke(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.sessions.revoke(auth.userId, id);
  }
}
