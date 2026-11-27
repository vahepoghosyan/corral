import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC, type AuthedRequest } from '../../common/auth-context';
import { readCookie } from '../../common/cookies';
import { AppConfig } from '../../config/app-config';
import { SessionsService } from '../sessions/sessions.service';

/**
 * Global HTTP guard: every route needs a valid session unless marked `@Public()`.
 * Sockets are authenticated in the handshake instead (see `RealtimeGateway`).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
    private readonly config: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);

    const auth = await this.sessions.resolve(readCookie(req.headers.cookie, this.config.get('SESSION_COOKIE_NAME')));
    if (auth) req.auth = auth;
    if (isPublic) return true;
    if (!auth) throw new UnauthorizedException('Not signed in');
    return true;
  }
}
