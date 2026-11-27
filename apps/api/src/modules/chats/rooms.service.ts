import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { ChatSummaryDto, CreateRoomRequest, RoomBanDto, RoomDetailsDto, RoomInvitationDto, UpdateRoomRequest } from '@corral/shared';
import { uniqueViolation } from '../../common/pg-errors';
import { Db, InjectDb } from '../../database/database.module';
import { attachments, chatMembers, chats, roomBans, roomInvitations, users } from '../../database/schema';
import { DeleteFilesJob, MAINTENANCE_JOBS, QUEUES } from '../../jobs/jobs.constants';
import { RealtimeService } from '../../realtime/realtime.service';
import { rooms } from '../../realtime/realtime.types';
import { UsersService } from '../users/users.service';
import { ChatPolicy } from './chat.policy';

const bannedBy = alias(users, 'banned_by');
const inviters = alias(users, 'inviter');

const roomNameTaken = (err: unknown) => {
  if (uniqueViolation(err) === 'chats_room_name_uq') return new ConflictException('A room with this name already exists');
  return err;
};

/** Rooms (2.4): lifecycle, membership, moderation and invitations. */
@Injectable()
export class RoomsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly policy: ChatPolicy,
    private readonly realtime: RealtimeService,
    private readonly users: UsersService,
    @InjectQueue(QUEUES.maintenance) private readonly maintenance: Queue<DeleteFilesJob>,
  ) {}

  /** (2.4.1) Any user may create a room and becomes its owner. */
  async create(userId: string, input: CreateRoomRequest): Promise<ChatSummaryDto> {
    const chat = await this.db
      .transaction(async (tx) => {
        const [room] = await tx
          .insert(chats)
          .values({ type: 'room', name: input.name, description: input.description ?? '', visibility: input.visibility, ownerId: userId })
          .returning();
        await tx.insert(chatMembers).values({ chatId: room.id, userId, role: 'owner' });
        return room;
      })
      .catch((err: unknown) => {
        throw roomNameTaken(err);
      });
    this.realtime.grantChat([userId], chat.id);
    this.realtime.membership({ chatId: chat.id, change: 'joined', userId }, [userId]);
    return { id: chat.id, type: 'room', title: chat.name!, visibility: chat.visibility, unreadCount: 0 };
  }

  async details(userId: string, chatId: string): Promise<RoomDetailsDto> {
    const { chat, member } = await this.policy.assert(userId, chatId, 'read');
    if (chat.type !== 'room') throw new NotFoundException('Not a room');
    const [admins, [{ n }]] = await Promise.all([
      this.db
        .select({ id: users.id, username: users.username, role: chatMembers.role })
        .from(chatMembers)
        .innerJoin(users, eq(users.id, chatMembers.userId))
        .where(and(eq(chatMembers.chatId, chatId), inArray(chatMembers.role, ['owner', 'admin'])))
        .orderBy(sql`${chatMembers.role} = 'owner' desc`, asc(sql`lower(${users.username})`)),
      this.db.select({ n: count() }).from(chatMembers).where(eq(chatMembers.chatId, chatId)),
    ]);
    const owner = admins.find((a) => a.role === 'owner')!;
    return {
      id: chat.id,
      name: chat.name!,
      description: chat.description,
      visibility: chat.visibility!,
      owner: { id: owner.id, username: owner.username },
      admins: admins.map((a) => ({ id: a.id, username: a.username })),
      memberCount: n,
      myRole: member.role,
    };
  }

  /** Owner only (Manage Room → Settings). */
  async update(userId: string, chatId: string, input: UpdateRoomRequest): Promise<void> {
    await this.policy.assert(userId, chatId, 'manage');
    await this.db
      .update(chats)
      .set(input)
      .where(eq(chats.id, chatId))
      .catch((err: unknown) => {
        throw roomNameTaken(err);
      });
    this.realtime.membership({ chatId, change: 'updated' });
  }

  /** (2.4.6) Owner only. Messages and attachment rows cascade; files are removed by a job after commit. */
  async remove(userId: string, chatId: string): Promise<void> {
    await this.policy.assert(userId, chatId, 'manage');
    const storageKeys = await this.db.transaction(async (tx) => {
      const files = await tx.select({ key: attachments.storageKey }).from(attachments).where(eq(attachments.chatId, chatId));
      await tx.delete(chats).where(eq(chats.id, chatId));
      return files.map((f) => f.key);
    });
    if (storageKeys.length) await this.maintenance.add(MAINTENANCE_JOBS.deleteFiles, { storageKeys });
    this.realtime.membership({ chatId, change: 'deleted' });
    this.realtime.closeChat(chatId);
  }

  /** (2.4.3, 2.4.5) Joining a public room. Idempotent. */
  async join(userId: string, chatId: string): Promise<void> {
    const d = await this.policy.assert(userId, chatId, 'join');
    if (d.member) return;
    const inserted = await this.db
      .insert(chatMembers)
      .values({ chatId, userId, role: 'member' })
      .onConflictDoNothing()
      .returning({ chatId: chatMembers.chatId });
    if (inserted.length === 0) return;
    this.realtime.grantChat([userId], chatId);
    this.realtime.membership({ chatId, change: 'joined', userId }, [userId]);
  }

  /** (2.4.5) Anyone but the owner may leave. */
  async leave(userId: string, chatId: string): Promise<void> {
    await this.policy.assert(userId, chatId, 'leave');
    await this.db.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)));
    this.realtime.membership({ chatId, change: 'left', userId }, [userId]);
    this.realtime.revokeChat(userId, chatId);
  }

  /**
   * (2.4.7, 2.4.8) Ban = remove from the room + put on the ban list (removing a member is
   * the same action). The user loses access to messages and files right away.
   */
  async ban(actorId: string, chatId: string, targetId: string): Promise<void> {
    const { member: actor } = await this.policy.assert(actorId, chatId, 'moderate');
    const target = await this.memberRow(chatId, targetId);
    if (!target && !(await this.users.findById(targetId))) throw new NotFoundException('User not found');
    this.policy.assertMemberAction(actor, target, 'ban', targetId);

    await this.db.transaction(async (tx) => {
      await tx.delete(chatMembers).where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, targetId)));
      await tx.delete(roomInvitations).where(and(eq(roomInvitations.chatId, chatId), eq(roomInvitations.inviteeId, targetId)));
      await tx
        .insert(roomBans)
        .values({ chatId, userId: targetId, bannedById: actorId })
        .onConflictDoUpdate({ target: [roomBans.chatId, roomBans.userId], set: { bannedById: actorId, createdAt: new Date() } });
    });
    this.realtime.membership({ chatId, change: 'removed', userId: targetId }, [targetId]);
    this.realtime.revokeChat(targetId, chatId);
  }

  /** (2.4.7) Removing from the ban list lets the user join again; it does not re-add them. */
  async unban(actorId: string, chatId: string, targetId: string): Promise<void> {
    await this.policy.assert(actorId, chatId, 'moderate');
    const removed = await this.db
      .delete(roomBans)
      .where(and(eq(roomBans.chatId, chatId), eq(roomBans.userId, targetId)))
      .returning({ userId: roomBans.userId });
    if (removed.length === 0) throw new NotFoundException('This user is not banned');
    this.realtime.membership({ chatId, change: 'unbanned', userId: targetId });
  }

  /** (2.4.7) Ban list with who banned each user. Admins only. */
  async bans(actorId: string, chatId: string): Promise<RoomBanDto[]> {
    await this.policy.assert(actorId, chatId, 'moderate');
    const rows = await this.db
      .select({
        userId: users.id,
        username: users.username,
        byId: bannedBy.id,
        byName: bannedBy.username,
        createdAt: roomBans.createdAt,
      })
      .from(roomBans)
      .innerJoin(users, eq(users.id, roomBans.userId))
      .leftJoin(bannedBy, eq(bannedBy.id, roomBans.bannedById))
      .where(eq(roomBans.chatId, chatId))
      .orderBy(asc(roomBans.createdAt));
    return rows.map((r) => ({
      user: { id: r.userId, username: r.username },
      bannedBy: r.byId && r.byName ? { id: r.byId, username: r.byName } : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async setAdmin(actorId: string, chatId: string, targetId: string, admin: boolean): Promise<void> {
    const { member: actor } = await this.policy.assert(actorId, chatId, 'moderate');
    const target = await this.memberRow(chatId, targetId);
    this.policy.assertMemberAction(actor, target, admin ? 'make-admin' : 'remove-admin', targetId);
    await this.db
      .update(chatMembers)
      .set({ role: admin ? 'admin' : 'member' })
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, targetId)));
    this.realtime.membership({ chatId, change: 'role', userId: targetId }, [targetId]);
  }

  /** (2.4.4, 2.4.9) Members of a private room invite by username. */
  async invite(actorId: string, chatId: string, username: string): Promise<void> {
    await this.policy.assert(actorId, chatId, 'invite');
    const invitee = await this.users.findByUsername(username);
    if (!invitee) throw new NotFoundException('No user with this username');
    if (invitee.id === actorId) throw new ConflictException('You are already in this room');
    if (await this.memberRow(chatId, invitee.id)) throw new ConflictException(`${invitee.username} is already a member`);
    if (await this.policy.isRoomBanned(chatId, invitee.id)) throw new ForbiddenException(`${invitee.username} is banned from this room`);
    // (2.3.5) A banned user cannot contact the user who banned them in any way.
    if (await this.policy.bannedEitherWay(actorId, invitee.id)) throw new ForbiddenException('You cannot invite this user');

    await this.db.insert(roomInvitations).values({ chatId, inviteeId: invitee.id, inviterId: actorId }).onConflictDoNothing();
    this.realtime.server.to(rooms.user(invitee.id)).emit('invitations:changed');
  }

  async myInvitations(userId: string): Promise<RoomInvitationDto[]> {
    const rows = await this.db
      .select({
        id: roomInvitations.id,
        roomId: chats.id,
        roomName: chats.name,
        description: chats.description,
        inviterId: inviters.id,
        inviterName: inviters.username,
        createdAt: roomInvitations.createdAt,
      })
      .from(roomInvitations)
      .innerJoin(chats, eq(chats.id, roomInvitations.chatId))
      .leftJoin(inviters, eq(inviters.id, roomInvitations.inviterId))
      .where(eq(roomInvitations.inviteeId, userId))
      .orderBy(asc(roomInvitations.createdAt));
    return rows.map((r) => ({
      id: r.id,
      room: { id: r.roomId, name: r.roomName!, description: r.description },
      inviter: r.inviterId && r.inviterName ? { id: r.inviterId, username: r.inviterName } : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /** Accepting re-checks the ban list and capacity: things may have changed since the invite. */
  async acceptInvitation(userId: string, invitationId: string): Promise<{ chatId: string }> {
    const [inv] = await this.db
      .select()
      .from(roomInvitations)
      .where(and(eq(roomInvitations.id, invitationId), eq(roomInvitations.inviteeId, userId)));
    if (!inv) throw new NotFoundException('Invitation not found');
    const chatId = inv.chatId;
    if (await this.policy.isRoomBanned(chatId, userId)) throw new ForbiddenException('You are banned from this room');
    if (await this.policy.isFull(chatId)) throw new ForbiddenException('This room is full');

    await this.db.transaction(async (tx) => {
      await tx.delete(roomInvitations).where(eq(roomInvitations.id, invitationId));
      await tx.insert(chatMembers).values({ chatId, userId, role: 'member' }).onConflictDoNothing();
    });
    this.realtime.grantChat([userId], chatId);
    this.realtime.membership({ chatId, change: 'joined', userId }, [userId]);
    this.realtime.server.to(rooms.user(userId)).emit('invitations:changed');
    return { chatId };
  }

  async declineInvitation(userId: string, invitationId: string): Promise<void> {
    const removed = await this.db
      .delete(roomInvitations)
      .where(and(eq(roomInvitations.id, invitationId), eq(roomInvitations.inviteeId, userId)))
      .returning({ id: roomInvitations.id });
    if (removed.length === 0) throw new NotFoundException('Invitation not found');
    this.realtime.server.to(rooms.user(userId)).emit('invitations:changed');
  }

  private async memberRow(chatId: string, userId: string) {
    const [m] = await this.db
      .select()
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)));
    return m ?? null;
  }
}
