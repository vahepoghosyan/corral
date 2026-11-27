import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { ContactDto, FriendRequestDto, FriendRequestsDto, UserDto } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { chatMembers, chats, friendRequests, friendships, userBans, users } from '../../database/schema';
import { RealtimeService } from '../../realtime/realtime.service';
import { rooms } from '../../realtime/realtime.types';
import { ChatPolicy } from '../chats/chat.policy';
import { PresenceService } from '../presence/presence.service';
import { UsersService } from '../users/users.service';

const fromUsers = alias(users, 'from_user');
const toUsers = alias(users, 'to_user');

const ordered = (a: string, b: string) => (a < b ? [a, b] : [b, a]) as [string, string];
const directKey = (a: string, b: string) => ordered(a, b).join(':');

/** Contacts (2.3): friend requests, friendships, user-to-user bans, personal dialogs. */
@Injectable()
export class ContactsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly users: UsersService,
    private readonly policy: ChatPolicy,
    private readonly presence: PresenceService,
    private readonly realtime: RealtimeService,
  ) {}

  /** (2.3.1) Friends with presence and the existing dialog, if any. */
  async list(userId: string): Promise<ContactDto[]> {
    const rows = await this.db
      .select({ id: users.id, username: users.username, avatar: users.avatarVersion })
      .from(friendships)
      .innerJoin(users, sql`${users.id} = case when ${friendships.userAId} = ${userId} then ${friendships.userBId} else ${friendships.userAId} end`)
      .where(or(eq(friendships.userAId, userId), eq(friendships.userBId, userId)))
      .orderBy(asc(sql`lower(${users.username})`));
    if (rows.length === 0) return [];

    const keys = rows.map((r) => directKey(userId, r.id));
    const [statuses, dialogs] = await Promise.all([
      this.presence.statuses(rows.map((r) => r.id)),
      this.db.select({ id: chats.id, key: chats.directKey }).from(chats).where(inArray(chats.directKey, keys)),
    ]);
    const dialogByKey = new Map(dialogs.map((d) => [d.key, d.id]));
    return rows.map((u) => ({
      user: u,
      presence: statuses.get(u.id) ?? 'offline',
      directChatId: dialogByKey.get(directKey(userId, u.id)) ?? null,
    }));
  }

  async requests(userId: string): Promise<FriendRequestsDto> {
    const rows = await this.db
      .select({
        id: friendRequests.id,
        message: friendRequests.message,
        createdAt: friendRequests.createdAt,
        fromId: fromUsers.id,
        fromName: fromUsers.username,
        toId: toUsers.id,
        toName: toUsers.username,
      })
      .from(friendRequests)
      .innerJoin(fromUsers, eq(fromUsers.id, friendRequests.fromUserId))
      .innerJoin(toUsers, eq(toUsers.id, friendRequests.toUserId))
      .where(or(eq(friendRequests.fromUserId, userId), eq(friendRequests.toUserId, userId)))
      .orderBy(asc(friendRequests.createdAt));
    const dto = (r: (typeof rows)[number]): FriendRequestDto => ({
      id: r.id,
      from: { id: r.fromId, username: r.fromName },
      to: { id: r.toId, username: r.toName },
      message: r.message,
      createdAt: r.createdAt.toISOString(),
    });
    return { incoming: rows.filter((r) => r.toId === userId).map(dto), outgoing: rows.filter((r) => r.fromId === userId).map(dto) };
  }

  /**
   * (2.3.2, 2.3.3) Sends a request that the recipient must confirm. If they already asked
   * us, this accepts their request instead.
   */
  async sendRequest(userId: string, input: { username?: string; userId?: string; message?: string }): Promise<{ status: 'sent' | 'accepted' }> {
    const target = input.userId ? await this.users.findById(input.userId) : await this.users.findByUsername(input.username!);
    if (!target) throw new NotFoundException('No user with this username');
    if (target.id === userId) throw new ConflictException('You cannot add yourself');
    // (2.3.5) Generic on purpose: do not tell a banned user who banned them.
    if (await this.policy.bannedEitherWay(userId, target.id)) throw new ForbiddenException('You cannot send a friend request to this user');
    if (await this.areFriends(userId, target.id)) throw new ConflictException(`You are already friends with ${target.username}`);

    const [reverse] = await this.db
      .select({ id: friendRequests.id })
      .from(friendRequests)
      .where(and(eq(friendRequests.fromUserId, target.id), eq(friendRequests.toUserId, userId)));
    if (reverse) {
      await this.accept(userId, reverse.id);
      return { status: 'accepted' };
    }

    const inserted = await this.db
      .insert(friendRequests)
      .values({ fromUserId: userId, toUserId: target.id, message: input.message || null })
      .onConflictDoNothing()
      .returning({ id: friendRequests.id });
    if (inserted.length === 0) throw new ConflictException('Friend request already sent');
    this.changed(userId, target.id);
    return { status: 'sent' };
  }

  async accept(userId: string, requestId: string): Promise<void> {
    const [req] = await this.db
      .select()
      .from(friendRequests)
      .where(and(eq(friendRequests.id, requestId), eq(friendRequests.toUserId, userId)));
    if (!req) throw new NotFoundException('Friend request not found');
    if (await this.policy.bannedEitherWay(userId, req.fromUserId)) throw new ForbiddenException('You cannot accept this request');

    const [a, b] = ordered(userId, req.fromUserId);
    await this.db.transaction(async (tx) => {
      await tx.insert(friendships).values({ userAId: a, userBId: b }).onConflictDoNothing();
      await tx.delete(friendRequests).where(this.requestsBetween(userId, req.fromUserId));
    });
    this.changed(userId, req.fromUserId);
  }

  /** Decline (recipient) or cancel (sender). */
  async dismiss(userId: string, requestId: string): Promise<void> {
    const removed = await this.db
      .delete(friendRequests)
      .where(and(eq(friendRequests.id, requestId), or(eq(friendRequests.toUserId, userId), eq(friendRequests.fromUserId, userId))))
      .returning();
    if (removed.length === 0) throw new NotFoundException('Friend request not found');
    this.changed(removed[0].fromUserId, removed[0].toUserId);
  }

  /** (2.3.4) The dialog stays, read-only, until they are friends again. */
  async unfriend(userId: string, otherId: string): Promise<void> {
    const [a, b] = ordered(userId, otherId);
    const removed = await this.db
      .delete(friendships)
      .where(and(eq(friendships.userAId, a), eq(friendships.userBId, b)))
      .returning();
    if (removed.length === 0) throw new NotFoundException('Not in your friends');
    this.changed(userId, otherId);
  }

  /**
   * (2.3.5) Ban: ends the friendship, drops pending requests both ways, freezes the dialog
   * (history stays readable) and blocks any further contact from the banned user.
   */
  async ban(userId: string, targetId: string): Promise<void> {
    if (targetId === userId) throw new ConflictException('You cannot ban yourself');
    if (!(await this.users.findById(targetId))) throw new NotFoundException('User not found');
    const [a, b] = ordered(userId, targetId);
    await this.db.transaction(async (tx) => {
      await tx.insert(userBans).values({ blockerId: userId, blockedId: targetId }).onConflictDoNothing();
      await tx.delete(friendships).where(and(eq(friendships.userAId, a), eq(friendships.userBId, b)));
      await tx.delete(friendRequests).where(this.requestsBetween(userId, targetId));
    });
    this.changed(userId, targetId);
  }

  async unban(userId: string, targetId: string): Promise<void> {
    const removed = await this.db
      .delete(userBans)
      .where(and(eq(userBans.blockerId, userId), eq(userBans.blockedId, targetId)))
      .returning();
    if (removed.length === 0) throw new NotFoundException('This user is not banned');
    this.changed(userId, targetId);
  }

  /** Users I have banned. */
  async bans(userId: string): Promise<UserDto[]> {
    return this.db
      .select({ id: users.id, username: users.username })
      .from(userBans)
      .innerJoin(users, eq(users.id, userBans.blockedId))
      .where(eq(userBans.blockerId, userId))
      .orderBy(asc(sql`lower(${users.username})`));
  }

  /**
   * (2.5.1) Opens the personal dialog with a user, creating it on first use. A new dialog
   * needs friendship and no ban (2.3.6); an existing one is returned even when frozen,
   * so its history stays readable.
   */
  async openDirect(userId: string, peerId: string): Promise<{ chatId: string }> {
    if (peerId === userId) throw new ConflictException('That is you');
    const key = directKey(userId, peerId);
    const [existing] = await this.db.select({ id: chats.id }).from(chats).where(eq(chats.directKey, key));
    if (existing) return { chatId: existing.id };

    const frozen = await this.policy.frozenBetween(userId, peerId);
    if (frozen === 'banned') throw new ForbiddenException('You cannot message this user');
    if (frozen === 'not_friends') throw new ForbiddenException('You can only message friends');

    const chatId = await this.db.transaction(async (tx) => {
      const [created] = await tx.insert(chats).values({ type: 'direct', directKey: key }).onConflictDoNothing().returning({ id: chats.id });
      if (!created) {
        // Created concurrently by the other user.
        const [row] = await tx.select({ id: chats.id }).from(chats).where(eq(chats.directKey, key));
        return row.id;
      }
      await tx.insert(chatMembers).values([
        { chatId: created.id, userId },
        { chatId: created.id, userId: peerId },
      ]);
      return created.id;
    });
    this.realtime.grantChat([userId, peerId], chatId);
    this.realtime.membership({ chatId, change: 'joined' }, [userId, peerId]);
    return { chatId };
  }

  private async areFriends(a: string, b: string) {
    const [lo, hi] = ordered(a, b);
    const [row] = await this.db
      .select({ a: friendships.userAId })
      .from(friendships)
      .where(and(eq(friendships.userAId, lo), eq(friendships.userBId, hi)));
    return !!row;
  }

  private requestsBetween(a: string, b: string) {
    return or(
      and(eq(friendRequests.fromUserId, a), eq(friendRequests.toUserId, b)),
      and(eq(friendRequests.fromUserId, b), eq(friendRequests.toUserId, a)),
    )!;
  }

  /** Both users refetch contacts and chats (frozen state of their dialog may have changed). */
  private changed(a: string, b: string) {
    this.realtime.server.to([rooms.user(a), rooms.user(b)]).emit('contacts:changed');
  }
}
