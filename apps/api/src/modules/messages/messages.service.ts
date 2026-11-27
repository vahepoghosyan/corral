import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AttachmentDto, HistoryPage, MessageDto, SendMessagePayload, UnreadUpdate } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { attachments, chatMembers, messages, users } from '../../database/schema';
import { DeleteFilesJob, MAINTENANCE_JOBS, QUEUES } from '../../jobs/jobs.constants';
import { RealtimeService } from '../../realtime/realtime.service';
import { rooms } from '../../realtime/realtime.types';
import { AttachmentsService, toAttachmentDto } from '../attachments/attachments.service';
import { ChatPolicy } from '../chats/chat.policy';

const replies = alias(messages, 'reply');
const replyAuthors = alias(users, 'reply_author');

/** Quoted reply text is cut to this many characters in the DTO. */
const REPLY_PREVIEW_CHARS = 200;

@Injectable()
export class MessagesService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly policy: ChatPolicy,
    private readonly realtime: RealtimeService,
    @InjectQueue(QUEUES.maintenance) private readonly maintenance: Queue<DeleteFilesJob>,
    private readonly attachments: AttachmentsService,
  ) {}

  /**
   * (2.5) Permission check → persist (message + unread counters in one
   * transaction) → emit once to `chat:<id>`. Offline members need nothing
   * else: they see the unread counter and history on next load.
   */
  async send(userId: string, input: SendMessagePayload): Promise<MessageDto> {
    await this.policy.assert(userId, input.chatId, 'post');

    const id = await this.db.transaction(async (tx) => {
      if (input.replyToId !== undefined) {
        const [target] = await tx
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.id, input.replyToId), eq(messages.chatId, input.chatId)));
        if (!target) throw new BadRequestException('The message you reply to is not in this chat');
      }
      const [row] = await tx
        .insert(messages)
        .values({ chatId: input.chatId, authorId: userId, body: input.body, replyToId: input.replyToId ?? null })
        .returning({ id: messages.id });
      await this.attachments.linkToMessage(tx, userId, input.chatId, row.id, input.attachments ?? []);
      await tx
        .update(chatMembers)
        .set({ unreadCount: sql`${chatMembers.unreadCount} + 1` })
        .where(and(eq(chatMembers.chatId, input.chatId), ne(chatMembers.userId, userId)));
      await tx
        .update(chatMembers)
        .set({ lastReadMessageId: row.id, unreadCount: 0 })
        .where(and(eq(chatMembers.chatId, input.chatId), eq(chatMembers.userId, userId)));
      return row.id;
    });

    const [dto] = await this.load([id]);
    this.realtime.server.to(rooms.chat(input.chatId)).emit('message:new', dto);
    return dto;
  }

  /**
   * (2.5.4) Authors edit their own messages while they can still post there (a frozen
   * dialog is read-only). Everyone sees the "edited" mark via `editedAt`.
   */
  async edit(userId: string, messageId: number, body: string): Promise<MessageDto> {
    const msg = await this.find(messageId);
    await this.policy.assert(userId, msg.chatId, 'post');
    this.policy.assertCanEdit(userId, msg.authorId);
    if (!body.trim()) {
      // Text may only be cleared when attachments remain.
      const [file] = await this.db.select({ id: attachments.id }).from(attachments).where(eq(attachments.messageId, messageId)).limit(1);
      if (!file) throw new BadRequestException('Message is empty');
    }
    await this.db.update(messages).set({ body, editedAt: new Date() }).where(eq(messages.id, messageId));
    const [dto] = await this.load([messageId]);
    this.realtime.server.to(rooms.chat(msg.chatId)).emit('message:updated', dto);
    return dto;
  }

  /**
   * (2.5.5) By the author, or by a room admin in rooms. Not recoverable: the row goes,
   * replies keep their text but lose the quote, attachment files are deleted by a job.
   */
  async remove(userId: string, messageId: number): Promise<{ messageId: number }> {
    const msg = await this.find(messageId);
    const { chat, member } = await this.policy.assert(userId, msg.chatId, 'read');
    // A frozen dialog is read-only for its participants too.
    if (chat.type === 'direct') await this.policy.assert(userId, msg.chatId, 'post');
    this.policy.assertCanDelete(member, chat, msg.authorId);

    const storageKeys = await this.db.transaction(async (tx) => {
      const files = await tx.select({ key: attachments.storageKey }).from(attachments).where(eq(attachments.messageId, messageId));
      // Members who had not read it yet get their counter back.
      await tx
        .update(chatMembers)
        .set({ unreadCount: sql`greatest(${chatMembers.unreadCount} - 1, 0)` })
        .where(
          and(
            eq(chatMembers.chatId, msg.chatId),
            sql`${chatMembers.userId} is distinct from ${msg.authorId}`,
            sql`coalesce(${chatMembers.lastReadMessageId}, 0) < ${messageId}`,
          ),
        );
      await tx.delete(messages).where(eq(messages.id, messageId));
      return files.map((f) => f.key);
    });
    if (storageKeys.length) await this.maintenance.add(MAINTENANCE_JOBS.deleteFiles, { storageKeys });
    this.realtime.server.to(rooms.chat(msg.chatId)).emit('message:deleted', { chatId: msg.chatId, messageId });
    return { messageId };
  }

  private async find(messageId: number) {
    const [msg] = await this.db
      .select({ chatId: messages.chatId, authorId: messages.authorId })
      .from(messages)
      .where(eq(messages.id, messageId));
    if (!msg) throw new NotFoundException('Message not found');
    return msg;
  }

  /** (2.5.6) Keyset pagination, newest first in the query, returned oldest → newest. */
  async history(chatId: string, before: number | undefined, limit: number): Promise<HistoryPage> {
    const ids = await this.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.chatId, chatId), before ? lt(messages.id, before) : undefined))
      .orderBy(desc(messages.id))
      .limit(limit + 1);
    const hasMore = ids.length > limit;
    const page = ids.slice(0, limit).map((r) => r.id);
    const items = await this.load(page);
    return { items, nextBefore: hasMore ? page[page.length - 1] : null };
  }

  /**
   * Moves the read cursor forward (never back) and recomputes the unread counter
   * from it. The new count goes to every tab of the user.
   */
  async markRead(userId: string, chatId: string, lastReadMessageId: number): Promise<UnreadUpdate> {
    await this.policy.assert(userId, chatId, 'read');
    const cursor = sql`greatest(coalesce(${chatMembers.lastReadMessageId}, 0), ${lastReadMessageId})`;
    const [row] = await this.db
      .update(chatMembers)
      .set({
        lastReadMessageId: cursor,
        unreadCount: sql`(
          select count(*)::int from ${messages}
          where ${messages.chatId} = ${chatId}
            and ${messages.id} > ${cursor}
            and ${messages.authorId} is distinct from ${userId}
        )`,
      })
      .where(and(eq(chatMembers.chatId, chatId), eq(chatMembers.userId, userId)))
      .returning({ unreadCount: chatMembers.unreadCount });
    const update: UnreadUpdate = { chatId, unreadCount: row?.unreadCount ?? 0 };
    this.realtime.server.to(rooms.user(userId)).emit('unread:update', update);
    return update;
  }

  /** Builds DTOs for the given ids, ordered oldest → newest. */
  private async load(ids: number[]): Promise<MessageDto[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        id: messages.id,
        chatId: messages.chatId,
        body: messages.body,
        createdAt: messages.createdAt,
        editedAt: messages.editedAt,
        authorId: users.id,
        authorName: users.username,
        authorAvatar: users.avatarVersion,
        replyId: replies.id,
        replyBody: replies.body,
        replyAuthorId: replyAuthors.id,
        replyAuthorName: replyAuthors.username,
      })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.authorId))
      .leftJoin(replies, eq(replies.id, messages.replyToId))
      .leftJoin(replyAuthors, eq(replyAuthors.id, replies.authorId))
      .where(inArray(messages.id, ids))
      .orderBy(messages.id);

    const files = await this.db.select().from(attachments).where(inArray(attachments.messageId, ids)).orderBy(attachments.createdAt);
    const filesByMessage = new Map<number, AttachmentDto[]>();
    for (const f of files) {
      const list = filesByMessage.get(f.messageId!) ?? [];
      list.push(toAttachmentDto(f));
      filesByMessage.set(f.messageId!, list);
    }

    return rows.map((r) => ({
      id: r.id,
      chatId: r.chatId,
      author: r.authorId && r.authorName ? { id: r.authorId, username: r.authorName, avatar: r.authorAvatar } : null,
      body: r.body,
      replyTo:
        r.replyId !== null
          ? {
              id: r.replyId,
              author: r.replyAuthorId && r.replyAuthorName ? { id: r.replyAuthorId, username: r.replyAuthorName } : null,
              body: (r.replyBody ?? '').slice(0, REPLY_PREVIEW_CHARS),
            }
          : null,
      attachments: filesByMessage.get(r.id) ?? [],
      createdAt: r.createdAt.toISOString(),
      editedAt: r.editedAt?.toISOString() ?? null,
    }));
  }
}
