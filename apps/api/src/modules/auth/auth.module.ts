import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimiter } from '../../common/rate-limit';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { SocketAuthenticator } from '../../realtime/socket-authenticator';
import { SessionsModule } from '../sessions/sessions.module';
import { SessionsService } from '../sessions/sessions.service';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionGuard } from './session.guard';

/**
 * Registration, sign in/out, password reset and change (2.1).
 * Owns the session cookie, the global `SessionGuard` for HTTP, and the socket
 * handshake (the connection gateway gets its `SocketAuthenticator` from here).
 */
@Module({
  imports: [SessionsModule, UsersModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    RateLimiter,
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: SocketAuthenticator, useExisting: SessionsService },
    RealtimeGateway,
  ],
})
export class AuthModule {}
