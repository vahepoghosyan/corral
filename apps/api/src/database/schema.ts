/**
 * Database schema (Drizzle). Source of truth for migrations: edit here, then
 * `npm run db:generate` to produce a new SQL file in ./drizzle.
 *
 * Key decisions:
 * - Rooms and personal dialogs are both rows in `chats` (requirements 2.5.1).
 * - Message ids are bigint identity, used for keyset pagination ("before id X")
 *   and as read cursors.
 * - Deleting a room cascades to members, bans, invitations, messages and
 *   attachment rows; files on disk are removed by a background job.
 * - Deleting a user cascades to the rooms they own (2.1.5); their messages in
 *   other chats stay, with author set to null.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const chatType = pgEnum('chat_type', ['room', 'direct']);
export const roomVisibility = pgEnum('room_visibility', ['public', 'private']);
export const memberRole = pgEnum('member_role', ['owner', 'admin', 'member']);

// ---------------------------------------------------------------- users & auth

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Stored lower-cased. */
    email: text('email').notNull(),
    /** Immutable after registration; uniqueness is case-insensitive. */
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    /** Profile picture in FileStorage (server-generated key), and an opaque version for cache-busting URLs. */
    avatarKey: text('avatar_key'),
    avatarVersion: text('avatar_version'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    uniqueIndex('users_username_lower_uq').on(sql`lower(${t.username})`),
  ],
);

/** One row per signed-in browser. The cookie holds a random token; only its hash is stored. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex('sessions_token_hash_uq').on(t.tokenHash), index('sessions_user_idx').on(t.userId)],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('password_reset_token_hash_uq').on(t.tokenHash)],
);

// ---------------------------------------------------------------- contacts

export const friendRequests = pgTable(
  'friend_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toUserId: uuid('to_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('friend_requests_pair_uq').on(t.fromUserId, t.toUserId),
    index('friend_requests_to_idx').on(t.toUserId),
    check('friend_requests_not_self', sql`${t.fromUserId} <> ${t.toUserId}`),
  ],
);

/** Undirected friendship stored once, with user_a_id < user_b_id. */
export const friendships = pgTable(
  'friendships',
  {
    userAId: uuid('user_a_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userBId: uuid('user_b_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userAId, t.userBId] }),
    index('friendships_b_idx').on(t.userBId),
    check('friendships_ordered', sql`${t.userAId} < ${t.userBId}`),
  ],
);

/** User-to-user ban (2.3.5). Directed: blocker banned blocked. */
export const userBans = pgTable(
  'user_bans',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index('user_bans_blocked_idx').on(t.blockedId),
    check('user_bans_not_self', sql`${t.blockerId} <> ${t.blockedId}`),
  ],
);

// ---------------------------------------------------------------- chats

export const chats = pgTable(
  'chats',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: chatType('type').notNull(),
    // Room-only fields (null for direct chats).
    name: text('name'),
    description: text('description').notNull().default(''),
    visibility: roomVisibility('visibility'),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
    /** Direct chats only: "<smallerUserId>:<largerUserId>", guarantees one dialog per pair. */
    directKey: text('direct_key'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('chats_room_name_uq').on(sql`lower(${t.name})`).where(sql`${t.type} = 'room'`),
    uniqueIndex('chats_direct_key_uq').on(t.directKey),
    index('chats_public_catalog_idx').on(t.visibility).where(sql`${t.type} = 'room'`),
    check(
      'chats_shape',
      sql`(${t.type} = 'room' AND ${t.name} IS NOT NULL AND ${t.visibility} IS NOT NULL AND ${t.ownerId} IS NOT NULL AND ${t.directKey} IS NULL)
       OR (${t.type} = 'direct' AND ${t.directKey} IS NOT NULL AND ${t.name} IS NULL AND ${t.ownerId} IS NULL)`,
    ),
  ],
);

export const chatMembers = pgTable(
  'chat_members',
  {
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: memberRole('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    /** Read cursor: last message id the user has seen in this chat. */
    lastReadMessageId: bigint('last_read_message_id', { mode: 'number' }),
    /** Denormalized unread counter (incremented on new message, reset on read). */
    unreadCount: integer('unread_count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.chatId, t.userId] }), index('chat_members_user_idx').on(t.userId)],
);

/** Room bans (2.4.8). Removing a member by an admin also creates a ban. */
export const roomBans = pgTable(
  'room_bans',
  {
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bannedById: uuid('banned_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.chatId, t.userId] })],
);

export const roomInvitations = pgTable(
  'room_invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    inviteeId: uuid('invitee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    inviterId: uuid('inviter_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [unique('room_invitations_uq').on(t.chatId, t.inviteeId), index('room_invitations_invitee_idx').on(t.inviteeId)],
);

// ---------------------------------------------------------------- messages

export const messages = pgTable(
  'messages',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull().default(''),
    replyToId: bigint('reply_to_id', { mode: 'number' }).references((): AnyPgColumn => messages.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
  },
  (t) => [
    index('messages_chat_id_idx').on(t.chatId, t.id),
    // Deleting a message nulls reply_to_id on its replies; without this every delete scans the table.
    index('messages_reply_to_idx').on(t.replyToId),
    check('messages_body_size', sql`octet_length(${t.body}) <= 3072`),
  ],
);

/**
 * Uploaded files. Uploaded first (message_id null), then linked when the
 * message is sent. Access is checked against chat membership, not uploader.
 */
export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    messageId: bigint('message_id', { mode: 'number' }).references(() => messages.id, { onDelete: 'cascade' }),
    uploaderId: uuid('uploader_id').references(() => users.id, { onDelete: 'set null' }),
    /** Key inside FileStorage (not a user-supplied path). */
    storageKey: text('storage_key').notNull(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    isImage: boolean('is_image').notNull().default(false),
    comment: text('comment'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('attachments_storage_key_uq').on(t.storageKey),
    index('attachments_chat_idx').on(t.chatId),
    index('attachments_message_idx').on(t.messageId),
  ],
);
