import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, eq, or } from 'drizzle-orm';
import { LIMITS } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { chatMembers, chats, friendships, roomBans, userBans } from '../../database/schema';

/**
 * Chat-level actions:
 * - read:     see messages and members (members only).
 * - post:     send; in direct chats only between friends with no ban either way (2.3.6).
 * - join:     public room, not banned, not full (2.4.3, 2.4.5).
 * - leave:    any member except the owner (2.4.5).
 * - invite:   any member of a room (2.4.9 for private rooms; public rooms too, as a direct
 *             nudge to people who have not found the room yet).
 * - moderate: room admins and the owner (2.4.7): delete others' messages, ban/unban,
 *             remove members, view the ban list, manage admins.
 * - manage:   the owner: room settings and deletion (2.4.5, 2.4.7).
 */
export type ChatAction = 'read' | 'post' | 'join' | 'leave' | 'invite' | 'moderate' | 'manage';

/** Actions on another member, checked by `assertMemberAction`. */
export type MemberAction = 'ban' | 'make-admin' | 'remove-admin';

export type ChatRow = typeof chats.$inferSelect;
export type MemberRow = typeof chatMembers.$inferSelect;
export type FrozenReason = 'banned' | 'not_friends';

export type Decision =
  | { allowed: true; chat: ChatRow; member: MemberRow | null }
  | { allowed: false; status: 403 | 404; reason: string };

const isAdmin = (m: MemberRow | null) => m?.role === 'owner' || m?.role === 'admin';

/**
 * The single place that decides what a user may do in a chat. HTTP routes use
 * it through `ChatAccessGuard`, socket handlers and services call `assert*()`.
 * Never check roles or membership inline in a handler.
 */
@Injectable()
export class ChatPolicy {
  constructor(@InjectDb() private readonly db: Db) {}

  async decide(userId: string, chatId: string, action: ChatAction): Promise<Decision> {
    const [row] = await this.db
      .select({ chat: chats, member: chatMembers })
      .from(chats)
      .leftJoin(chatMembers, and(eq(chatMembers.chatId, chats.id), eq(chatMembers.userId, userId)))
      .where(eq(chats.id, chatId));

    // Private rooms and other people's dialogs are invisible to non-members.
    const hidden = { allowed: false, status: 404, reason: 'Chat not found' } as const;
    if (!row) return hidden;
    const { chat, member } = row;
    const isPublicRoom = chat.type === 'room' && chat.visibility === 'public';
    if (!member && !isPublicRoom) return hidden;

    const ok = { allowed: true, chat, member } as const;
    const deny = (reason: string) => ({ allowed: false, status: 403, reason }) as const;
    const notMember = deny(chat.type === 'room' ? 'Join the room first' : 'Not a participant');

    switch (action) {
      case 'read':
        return member ? ok : notMember;

      case 'post': {
        if (!member) return notMember;
        if (chat.type === 'direct') {
          const frozen = await this.directFrozen(chat, userId);
          if (frozen === 'banned') return deny('This conversation is frozen');
          if (frozen === 'not_friends') return deny('You can only message friends');
        }
        return ok;
      }

      case 'join': {
        if (!isPublicRoom) return hidden;
        if (member) return ok;
        if (await this.isRoomBanned(chatId, userId)) return deny('You are banned from this room');
        if (await this.isFull(chatId)) return deny('This room is full');
        return ok;
      }

      case 'leave':
        if (chat.type !== 'room' || !member) return notMember;
        if (member.role === 'owner') return deny('The owner cannot leave the room; delete it instead');
        return ok;

      case 'invite':
        if (chat.type !== 'room' || !member) return notMember;
        return ok;

      case 'moderate':
        if (chat.type !== 'room' || !member) return notMember;
        return isAdmin(member) ? ok : deny('Only room admins can do this');

      case 'manage':
        if (chat.type !== 'room' || !member) return notMember;
        return member.role === 'owner' ? ok : deny('Only the room owner can do this');
    }
  }

  /** Throws the matching HTTP exception (fine in socket handlers too: its message goes into the ack). */
  async assert(userId: string, chatId: string, action: ChatAction) {
    const d = await this.decide(userId, chatId, action);
    if (!d.allowed) throw d.status === 404 ? new NotFoundException(d.reason) : new ForbiddenException(d.reason);
    return d as Extract<Decision, { allowed: true }> & { member: MemberRow };
  }

  /**
   * (2.4.7) Admins act on plain members (ban/remove, make admin) and may take admin
   * status from other admins. Only the owner may ban an admin. Nobody acts on the owner
   * or on themselves through these actions.
   */
  assertMemberAction(actor: MemberRow, target: MemberRow | null, action: MemberAction, targetUserId: string) {
    if (!isAdmin(actor)) throw new ForbiddenException('Only room admins can do this');
    if (targetUserId === actor.userId) throw new ForbiddenException('You cannot do this to yourself');
    if (target?.role === 'owner') throw new ForbiddenException('The owner cannot be changed');
    switch (action) {
      case 'ban':
        if (target?.role === 'admin' && actor.role !== 'owner') {
          throw new ForbiddenException('Only the owner can ban an admin; remove their admin status first');
        }
        return;
      case 'make-admin':
        if (!target) throw new NotFoundException('Not a member of this room');
        if (target.role !== 'member') throw new ForbiddenException('Already an admin');
        return;
      case 'remove-admin':
        if (target?.role !== 'admin') throw new ForbiddenException('Not an admin');
        return;
    }
  }

  /** (2.5.4) Only the author edits, and only where they could still post. */
  assertCanEdit(userId: string, authorId: string | null) {
    if (authorId !== userId) throw new ForbiddenException('You can only edit your own messages');
  }

  /** (2.5.5) The author, or a room admin in room chats. */
  assertCanDelete(actor: MemberRow, chat: ChatRow, authorId: string | null) {
    if (authorId === actor.userId) return;
    if (chat.type === 'room' && isAdmin(actor)) return;
    throw new ForbiddenException('You can only delete your own messages');
  }

  /** (2.3.5, 2.3.6) Why a direct chat is read-only for this user, or null if they can write. */
  async directFrozen(chat: ChatRow, userId: string): Promise<FrozenReason | null> {
    const [a, b] = chat.directKey!.split(':');
    const peer = a === userId ? b : a;
    return this.frozenBetween(userId, peer);
  }

  async frozenBetween(userId: string, peerId: string): Promise<FrozenReason | null> {
    if (await this.bannedEitherWay(userId, peerId)) return 'banned';
    const [lo, hi] = [userId, peerId].sort();
    const [friends] = await this.db
      .select({ a: friendships.userAId })
      .from(friendships)
      .where(and(eq(friendships.userAId, lo), eq(friendships.userBId, hi)));
    return friends ? null : 'not_friends';
  }

  async bannedEitherWay(a: string, b: string): Promise<boolean> {
    const [ban] = await this.db
      .select({ blockerId: userBans.blockerId })
      .from(userBans)
      .where(
        or(
          and(eq(userBans.blockerId, a), eq(userBans.blockedId, b)),
          and(eq(userBans.blockerId, b), eq(userBans.blockedId, a)),
        ),
      );
    return !!ban;
  }

  async isRoomBanned(chatId: string, userId: string): Promise<boolean> {
    const [banned] = await this.db
      .select({ userId: roomBans.userId })
      .from(roomBans)
      .where(and(eq(roomBans.chatId, chatId), eq(roomBans.userId, userId)));
    return !!banned;
  }

  async isFull(chatId: string): Promise<boolean> {
    const [{ n }] = await this.db.select({ n: count() }).from(chatMembers).where(eq(chatMembers.chatId, chatId));
    return n >= LIMITS.ROOM_MAX_MEMBERS;
  }
}
