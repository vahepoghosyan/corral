import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import type { ChatMemberDto, ChatSummaryDto, RoomCatalogItemDto } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { chatMembers, chats, friendships, userBans, users } from '../../database/schema';
import { PresenceService } from '../presence/presence.service';

const CATALOG_LIMIT = 100;

@Injectable()
export class ChatsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly presence: PresenceService,
  ) {}

  /** Ids of every chat the user belongs to (socket rooms on connect). */
  async chatIdsFor(userId: string): Promise<string[]> {
    const rows = await this.db.select({ id: chatMembers.chatId }).from(chatMembers).where(eq(chatMembers.userId, userId));
    return rows.map((r) => r.id);
  }

  /** Sidebar: rooms and dialogs with unread counters (stored per member, no COUNT(*)). */
  async listMine(userId: string): Promise<ChatSummaryDto[]> {
    const mine = await this.db
      .select({ chat: chats, unreadCount: chatMembers.unreadCount })
      .from(chatMembers)
      .innerJoin(chats, eq(chats.id, chatMembers.chatId))
      .where(eq(chatMembers.userId, userId))
      .orderBy(asc(chats.type), asc(sql`lower(${chats.name})`));

    const directIds = mine.filter((m) => m.chat.type === 'direct').map((m) => m.chat.id);
    const peers = directIds.length
      ? await this.db
          .select({ chatId: chatMembers.chatId, id: users.id, username: users.username, avatar: users.avatarVersion })
          .from(chatMembers)
          .innerJoin(users, eq(users.id, chatMembers.userId))
          .where(and(inArray(chatMembers.chatId, directIds), ne(chatMembers.userId, userId)))
      : [];
    const peerByChat = new Map(peers.map((p) => [p.chatId, p]));
    const peerIds = peers.map((p) => p.id);
    const [statuses, bans, friends] = await Promise.all([
      this.presence.statuses(peerIds),
      peerIds.length
        ? this.db
            .select({ blockerId: userBans.blockerId, blockedId: userBans.blockedId })
            .from(userBans)
            .where(
              or(
                and(eq(userBans.blockerId, userId), inArray(userBans.blockedId, peerIds)),
                and(eq(userBans.blockedId, userId), inArray(userBans.blockerId, peerIds)),
              ),
            )
        : Promise.resolve([]),
      peerIds.length
        ? this.db
            .select({ a: friendships.userAId, b: friendships.userBId })
            .from(friendships)
            .where(
              or(
                and(eq(friendships.userAId, userId), inArray(friendships.userBId, peerIds)),
                and(eq(friendships.userBId, userId), inArray(friendships.userAId, peerIds)),
              ),
            )
        : Promise.resolve([]),
    ]);
    const bannedWith = new Set(bans.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId)));
    const friendIds = new Set(friends.map((f) => (f.a === userId ? f.b : f.a)));
    // (2.3.5, 2.3.6) Dialogs are writable only between friends with no ban either way.
    const frozenReason = (peerId: string) => (bannedWith.has(peerId) ? 'banned' : friendIds.has(peerId) ? undefined : 'not_friends');

    return mine.map(({ chat, unreadCount }) => {
      if (chat.type === 'room') {
        return { id: chat.id, type: 'room', title: chat.name!, visibility: chat.visibility, unreadCount };
      }
      const peer = peerByChat.get(chat.id);
      return {
        id: chat.id,
        type: 'direct',
        title: peer?.username ?? 'deleted user',
        visibility: null,
        unreadCount,
        peer: peer ? { id: peer.id, username: peer.username, avatar: peer.avatar, presence: statuses.get(peer.id) ?? 'offline' } : undefined,
        frozen: peer ? frozenReason(peer.id) : 'not_friends',
      };
    });
  }

  /** (2.4.3) Public room catalog with optional name search. */
  async catalog(q: string | undefined): Promise<RoomCatalogItemDto[]> {
    const memberCount = count(chatMembers.userId);
    const rows = await this.db
      .select({ id: chats.id, name: chats.name, description: chats.description, memberCount })
      .from(chats)
      .leftJoin(chatMembers, eq(chatMembers.chatId, chats.id))
      .where(
        and(
          eq(chats.type, 'room'),
          eq(chats.visibility, 'public'),
          q ? ilike(chats.name, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined,
        ),
      )
      .groupBy(chats.id)
      .orderBy(desc(memberCount), asc(chats.name))
      .limit(CATALOG_LIMIT);
    return rows.map((r) => ({ ...r, name: r.name! }));
  }

  async members(chatId: string): Promise<ChatMemberDto[]> {
    const rows = await this.db
      .select({ id: users.id, username: users.username, avatar: users.avatarVersion, role: chatMembers.role })
      .from(chatMembers)
      .innerJoin(users, eq(users.id, chatMembers.userId))
      .where(eq(chatMembers.chatId, chatId))
      .orderBy(asc(sql`lower(${users.username})`));
    const statuses = await this.presence.statuses(rows.map((r) => r.id));
    return rows.map((r) => ({
      user: { id: r.id, username: r.username, avatar: r.avatar },
      role: r.role,
      presence: statuses.get(r.id) ?? 'offline',
    }));
  }
}
