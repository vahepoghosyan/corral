import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type {
  ChangePasswordRequest,
  ForgotPasswordRequest,
  LoginRequest,
  MeDto,
  RegisterRequest,
  ResetPasswordRequest,
} from '@corral/shared';
import { Auth, Public, type AuthContext } from '../../common/auth-context';
import { RateLimiter } from '../../common/rate-limit';
import { ZodPipe } from '../../common/zod';
import { AppConfig } from '../../config/app-config';
import { toMeDto, UsersService } from '../users/users.service';
import { AuthService, type ClientMeta } from './auth.service';
import { changePasswordSchema, deleteAccountSchema, forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from './dto/auth.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly config: AppConfig,
    private readonly limiter: RateLimiter,
  ) {}

  @Public()
  @Post('register')
  async register(
    @Body(new ZodPipe(registerSchema)) body: RegisterRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeDto> {
    await this.limiter.hit(`register:${req.ip}`, 20, 3600);
    const { user, session } = await this.auth.register(body, meta(req));
    this.setCookie(res, session.token, session.expiresAt, true);
    return toMeDto(user);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeDto> {
    // Only failed attempts count, so signing in from several browsers never locks anyone out.
    const key = `login:${req.ip}:${body.email}`;
    await this.limiter.check(key, 10);
    const { user, session } = await this.auth.login(body, meta(req)).catch(async (err: unknown) => {
      if (err instanceof UnauthorizedException) await this.limiter.record(key, 15 * 60);
      throw err;
    });
    this.setCookie(res, session.token, session.expiresAt, body.remember);
    return toMeDto(user);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Auth() auth: AuthContext, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(auth.sessionId, auth.userId);
    res.clearCookie(this.config.get('SESSION_COOKIE_NAME'), this.cookieBase());
  }

  @Get('me')
  async me(@Auth() auth: AuthContext): Promise<MeDto> {
    const user = await this.users.findById(auth.userId);
    if (!user) throw new NotFoundException();
    return toMeDto(user);
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(204)
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) body: ForgotPasswordRequest, @Req() req: Request): Promise<void> {
    await this.limiter.hit(`forgot:${req.ip}`, 10, 3600);
    await this.limiter.hit(`forgot:${body.email}`, 3, 3600);
    await this.auth.requestPasswordReset(body.email);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(204)
  async reset(@Body(new ZodPipe(resetPasswordSchema)) body: ResetPasswordRequest, @Req() req: Request): Promise<void> {
    await this.limiter.hit(`reset:${req.ip}`, 20, 3600);
    await this.auth.resetPassword(body);
  }

  @Post('password/change')
  @HttpCode(204)
  async change(@Auth() auth: AuthContext, @Body(new ZodPipe(changePasswordSchema)) body: ChangePasswordRequest): Promise<void> {
    await this.limiter.hit(`change:${auth.userId}`, 10, 15 * 60);
    await this.auth.changePassword(auth.userId, auth.sessionId, body);
  }

  /** (2.1.5) Delete account (password required). */
  @Delete('account')
  @HttpCode(204)
  async deleteAccount(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(deleteAccountSchema)) body: { password: string },
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.limiter.hit(`delete-account:${auth.userId}`, 10, 15 * 60);
    await this.auth.deleteAccount(auth.userId, body.password);
    res.clearCookie(this.config.get('SESSION_COOKIE_NAME'), this.cookieBase());
  }

  private cookieBase() {
    return { httpOnly: true, sameSite: 'lax' as const, secure: this.config.get('COOKIE_SECURE'), path: '/' };
  }

  /** (2.1.3) "Keep me signed in" → persistent cookie; otherwise it ends with the browser session. */
  private setCookie(res: Response, token: string, expiresAt: Date, persistent: boolean) {
    res.cookie(this.config.get('SESSION_COOKIE_NAME'), token, {
      ...this.cookieBase(),
      ...(persistent ? { expires: expiresAt } : {}),
    });
  }
}

function meta(req: Request): ClientMeta {
  return { userAgent: req.headers['user-agent'], ip: req.ip };
}
