import { ConflictException, Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import type { ChangePasswordRequest, LoginRequest, RegisterRequest, ResetPasswordRequest } from '@corral/shared';
import { hashPassword, verifyPassword } from '../../common/password';
import { uniqueViolation } from '../../common/pg-errors';
import { hashToken, randomToken } from '../../common/tokens';
import { AppConfig } from '../../config/app-config';
import { Db, InjectDb } from '../../database/database.module';
import { attachments, chatMembers, chats, friendships, passwordResetTokens, users } from '../../database/schema';
import { DeleteFilesJob, MAIL_JOBS, MAINTENANCE_JOBS, QUEUES, SendMailJob } from '../../jobs/jobs.constants';
import { RealtimeService } from '../../realtime/realtime.service';
import { rooms } from '../../realtime/realtime.types';
import { SessionsService } from '../sessions/sessions.service';
import { UsersService, type UserRow } from '../users/users.service';

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

/** Compared against when the email is unknown, so timing does not reveal which emails exist. */
const DUMMY_HASH = hashPassword('timing-equaliser');

export interface ClientMeta {
  userAgent?: string;
  ip?: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly config: AppConfig,
    @InjectQueue(QUEUES.mail) private readonly mail: Queue<SendMailJob>,
    @InjectQueue(QUEUES.maintenance) private readonly maintenance: Queue<DeleteFilesJob>,
    private readonly realtime: RealtimeService,
  ) {}

  /** (2.1.1) Registers and signs in. */
  async register(input: RegisterRequest, meta: ClientMeta) {
    const passwordHash = await hashPassword(input.password);
    let user: UserRow;
    try {
      [user] = await this.db.insert(users).values({ email: input.email, username: input.username, passwordHash }).returning();
    } catch (err) {
      const constraint = uniqueViolation(err);
      if (constraint === 'users_email_uq') throw new ConflictException('This email is already registered');
      if (constraint === 'users_username_lower_uq') throw new ConflictException('This username is taken');
      throw err;
    }
    const session = await this.sessions.create(user.id, meta);
    return { user, session };
  }

  /** (2.1.3) Generic error for unknown email and wrong password alike. */
  async login(input: LoginRequest, meta: ClientMeta) {
    const user = await this.users.findByEmail(input.email);
    const ok = user ? await verifyPassword(user.passwordHash, input.password) : (await verifyPassword(await DUMMY_HASH, input.password), false);
    if (!user || !ok) throw new UnauthorizedException('Invalid email or password');
    const session = await this.sessions.create(user.id, meta);
    return { user, session };
  }

  /** (2.1.3) Signs out the current browser only. */
  async logout(sessionId: string, userId: string) {
    await this.sessions.revoke(userId, sessionId).catch(() => undefined);
  }

  /** (2.1.4) Always succeeds from the caller's point of view; mails a one-hour link if the account exists. */
  async requestPasswordReset(email: string) {
    const user = await this.users.findByEmail(email);
    if (!user) return;
    const token = randomToken();
    await this.db.insert(passwordResetTokens).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    });
    const link = `${this.config.get('APP_URL')}/reset-password?token=${encodeURIComponent(token)}`;
    await this.mail.add(MAIL_JOBS.send, {
      to: user.email,
      subject: 'Reset your Corral password',
      text: `Hi ${user.username},\n\nUse this link within one hour to choose a new password:\n\n${link}\n\nIf you did not ask for this, ignore this email.\n`,
    });
  }

  /** (2.1.4) Sets a new password and signs out every session. */
  async resetPassword(input: ResetPasswordRequest) {
    const passwordHash = await hashPassword(input.password);
    const userId = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.tokenHash, hashToken(input.token)),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, new Date()),
          ),
        )
        .returning({ userId: passwordResetTokens.userId });
      if (!row) throw new BadRequestException('This reset link is invalid or has expired');
      await tx.update(users).set({ passwordHash }).where(eq(users.id, row.userId));
      return row.userId;
    });
    await this.sessions.revokeAll(userId);
  }

  /** (2.1.4) Requires the current password; other browsers are signed out. */
  async changePassword(userId: string, sessionId: string, input: ChangePasswordRequest) {
    const user = await this.users.findById(userId);
    if (!user || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.db.update(users).set({ passwordHash: await hashPassword(input.newPassword) }).where(eq(users.id, userId));
    await this.sessions.revokeOthers(userId, sessionId);
  }

  /**
   * (2.1.5) Deletes the account: rooms it owns go with all their messages and files;
   * memberships elsewhere are removed; its messages in other chats stay as "deleted user".
   */
  async deleteAccount(userId: string, password: string) {
    const user = await this.users.findById(userId);
    if (!user || !(await verifyPassword(user.passwordHash, password))) throw new BadRequestException('Password is incorrect');

    // Sessions first: this also drops the Redis session cache and disconnects every tab,
    // so nothing can act as the user while (or after) the rows go.
    await this.sessions.revokeAll(userId);

    const { owned, otherChats, friendIds, storageKeys } = await this.db.transaction(async (tx) => {
      const ownedRows = await tx.select({ id: chats.id }).from(chats).where(eq(chats.ownerId, userId));
      const owned = ownedRows.map((r) => r.id);
      const files = owned.length
        ? await tx.select({ key: attachments.storageKey }).from(attachments).where(inArray(attachments.chatId, owned))
        : [];
      const memberRows = await tx
        .select({ chatId: chatMembers.chatId })
        .from(chatMembers)
        .where(eq(chatMembers.userId, userId));
      const friends = await tx
        .select({ a: friendships.userAId, b: friendships.userBId })
        .from(friendships)
        .where(or(eq(friendships.userAId, userId), eq(friendships.userBId, userId)));
      // Cascades: owned rooms (→ members, bans, invitations, messages, attachment rows), memberships,
      // friendships, requests, bans; messages elsewhere keep their text with author = null.
      await tx.delete(users).where(eq(users.id, userId));
      return {
        owned,
        otherChats: memberRows.map((r) => r.chatId).filter((id) => !owned.includes(id)),
        friendIds: friends.map((f) => (f.a === userId ? f.b : f.a)),
        storageKeys: [...files.map((f) => f.key), ...(user.avatarKey ? [user.avatarKey] : [])],
      };
    });

    if (storageKeys.length) await this.maintenance.add(MAINTENANCE_JOBS.deleteFiles, { storageKeys });
    for (const chatId of owned) {
      this.realtime.membership({ chatId, change: 'deleted' });
      this.realtime.closeChat(chatId);
    }
    for (const chatId of otherChats) this.realtime.membership({ chatId, change: 'left', userId });
    if (friendIds.length) this.realtime.server.to(friendIds.map(rooms.user)).emit('contacts:changed');
  }
}
