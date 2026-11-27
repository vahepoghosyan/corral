import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from '../../common/auth-context';
import { ChatPolicy, type ChatAction } from './chat.policy';

const CHAT_ACTION = 'corral:chatAction';

/**
 * `@UseGuards(ChatAccessGuard) @ChatAccess('read')` on a route with a `:chatId` param.
 * Runs after the global `SessionGuard`.
 */
export const ChatAccess = (action: ChatAction) => SetMetadata(CHAT_ACTION, action);

@Injectable()
export class ChatAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly policy: ChatPolicy,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const action = this.reflector.getAllAndOverride<ChatAction>(CHAT_ACTION, [ctx.getHandler(), ctx.getClass()]);
    if (!action) throw new Error('ChatAccessGuard used without @ChatAccess()');
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const chatId = req.params.chatId;
    if (!req.auth || typeof chatId !== 'string') return false;
    await this.policy.assert(req.auth.userId, chatId, action);
    return true;
  }
}
