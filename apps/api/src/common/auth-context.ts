import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

/** Who is making the request. Set by `SessionGuard` (HTTP) and the socket handshake. */
export interface AuthContext {
  userId: string;
  sessionId: string;
}

export type AuthedRequest = Request & { auth?: AuthContext };

export const IS_PUBLIC = 'corral:isPublic';

/** Opt a route out of the global `SessionGuard`. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** `@Auth() auth: AuthContext` in a controller method behind `SessionGuard`. */
export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.auth) throw new Error('Auth() used on a route without SessionGuard');
  return req.auth;
});
