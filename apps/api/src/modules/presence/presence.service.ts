import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { inArray, or } from 'drizzle-orm';
import Redis from 'ioredis';
import { LIMITS, type PresenceStatus, type PresenceUpdate, type TabActivity } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { chatMembers, friendships } from '../../database/schema';
import { RealtimeService } from '../../realtime/realtime.service';
import { rooms } from '../../realtime/realtime.types';
import { REDIS } from '../../redis/redis.module';

/** A tab's entry disappears this long after its replica last refreshed it (crashed replica). */
const SOCKET_TTL_SEC = 90;
const HEARTBEAT_MS = 30_000;
const SWEEP_MS = 30_000;

const K = {
  /** HASH socketId → 'active' | 'idle', one per user. */
  sockets: (userId: string) => `presence:sockets:${userId}`,
  /**
   * ZSET socketId → expiry (ms), one per user: per-tab TTLs kept by hand so presence runs on
   * any Redis ≥ 6 (HEXPIRE needs 7.4). Expired tabs are pruned inside RECOMPUTE, atomically.
   */
  expiry: (userId: string) => `presence:expiry:${userId}`,
  /** HASH userId → last published status (absent = offline). */
  status: 'presence:status',
  /** ZSET userId → last time any replica refreshed one of the user's tabs. */
  seen: 'presence:seen',
  sweepLock: 'presence:sweep-lock',
};

/**
 * Recomputes a user's status from their tabs and stores it. Returns the new
 * status only if it changed, so exactly one replica publishes each change.
 * Any tab active → online; all idle → afk; no tabs → offline (2.2).
 * KEYS: sockets, expiry, status. ARGV: userId, now (ms); tabs whose expiry ≤ now are dropped first.
 */
const RECOMPUTE = `
local expired = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', ARGV[2])
for _, id in ipairs(expired) do
  redis.call('HDEL', KEYS[1], id)
  redis.call('ZREM', KEYS[2], id)
end
local vals = redis.call('HVALS', KEYS[1])
local st = 'offline'
for _, v in ipairs(vals) do
  if v == 'active' then st = 'online' break end
  st = 'afk'
end
local old = redis.call('HGET', KEYS[3], ARGV[1]) or 'offline'
if st == 'offline' then redis.call('HDEL', KEYS[3], ARGV[1]) else redis.call('HSET', KEYS[3], ARGV[1], st) end
if old == st then return false end
return st
`;

type RedisWithPresence = Redis & {
  presenceRecompute(socketsKey: string, expiryKey: string, statusKey: string, userId: string, now: number): Promise<PresenceStatus | null>;
};

/**
 * Online/AFK/offline (2.2). All state is in Redis so any replica can serve any tab.
 * Changes are coalesced locally for PRESENCE_BATCH_MS and then fanned out through
 * rooms: chat-presence rooms of the user's chats (tabs that show the chat) and
 * the `user:` rooms of their friends and of the user themself.
 */
@Injectable()
export class PresenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PresenceService.name);
  private readonly redis: RedisWithPresence;
  /** Outgoing changes waiting for the next flush (not state: lost changes are re-derived on recompute). */
  private pending = new Map<string, PresenceStatus>();
  private timers: NodeJS.Timeout[] = [];

  constructor(
    @Inject(REDIS) redis: Redis,
    @InjectDb() private readonly db: Db,
    private readonly realtime: RealtimeService,
  ) {
    redis.defineCommand('presenceRecompute', { numberOfKeys: 3, lua: RECOMPUTE });
    this.redis = redis as RedisWithPresence;
  }

  onModuleInit() {
    this.timers.push(
      setInterval(() => void this.flush().catch((e: Error) => this.logger.error(`flush: ${e.message}`)), LIMITS.PRESENCE_BATCH_MS),
      setInterval(() => void this.heartbeat().catch((e: Error) => this.logger.error(`heartbeat: ${e.message}`)), HEARTBEAT_MS),
      setInterval(() => void this.sweep().catch((e: Error) => this.logger.error(`sweep: ${e.message}`)), SWEEP_MS),
    );
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }

  async setTab(userId: string, socketId: string, activity: TabActivity) {
    const now = Date.now();
    await this.redis
      .multi()
      .hset(K.sockets(userId), socketId, activity)
      .zadd(K.expiry(userId), now + SOCKET_TTL_SEC * 1000, socketId)
      .zadd(K.seen, now, userId)
      .exec();
    await this.recompute(userId);
  }

  async removeTab(userId: string, socketId: string) {
    await this.redis.multi().hdel(K.sockets(userId), socketId).zrem(K.expiry(userId), socketId).exec();
    await this.recompute(userId);
  }

  async statuses(userIds: string[]): Promise<Map<string, PresenceStatus>> {
    const out = new Map<string, PresenceStatus>();
    if (userIds.length === 0) return out;
    const vals = await this.redis.hmget(K.status, ...userIds);
    userIds.forEach((id, i) => out.set(id, (vals[i] as PresenceStatus | null) ?? 'offline'));
    return out;
  }

  private async recompute(userId: string) {
    const changed = await this.redis.presenceRecompute(K.sockets(userId), K.expiry(userId), K.status, userId, Date.now());
    if (changed) this.pending.set(userId, changed);
  }

  /** Keeps this replica's tabs alive in Redis and re-derives their users' status. */
  private async heartbeat() {
    const sockets = await this.realtime.server.local.fetchSockets();
    if (sockets.length === 0) return;
    const now = Date.now();
    const users = new Set<string>();
    const pipe = this.redis.pipeline();
    for (const s of sockets) {
      users.add(s.data.userId);
      // HSETNX re-creates a tab lost from Redis (e.g. a restart) without overwriting its activity.
      pipe.hsetnx(K.sockets(s.data.userId), s.id, s.data.activity ?? 'active');
      pipe.zadd(K.expiry(s.data.userId), now + SOCKET_TTL_SEC * 1000, s.id);
    }
    for (const u of users) pipe.zadd(K.seen, now, u);
    await pipe.exec();
    for (const u of users) await this.recompute(u);
  }

  /**
   * Users nobody refreshed recently (their replica crashed): their tab entries
   * have expired, so recomputing turns them offline. One replica at a time.
   */
  private async sweep() {
    const locked = await this.redis.set(K.sweepLock, '1', 'PX', SWEEP_MS - 1000, 'NX');
    if (!locked) return;
    const stale = await this.redis.zrangebyscore(K.seen, 0, Date.now() - SOCKET_TTL_SEC * 1000);
    for (const userId of stale) {
      await this.recompute(userId);
      if ((await this.redis.hlen(K.sockets(userId))) === 0) await this.redis.zrem(K.seen, userId);
    }
  }

  /** Publishes coalesced changes: one emit per target room, never one per member. */
  private async flush() {
    if (this.pending.size === 0) return;
    const batch = this.pending;
    this.pending = new Map();
    const userIds = [...batch.keys()];

    const [memberships, friends] = await Promise.all([
      this.db
        .select({ userId: chatMembers.userId, chatId: chatMembers.chatId })
        .from(chatMembers)
        .where(inArray(chatMembers.userId, userIds)),
      this.db
        .select({ a: friendships.userAId, b: friendships.userBId })
        .from(friendships)
        .where(or(inArray(friendships.userAId, userIds), inArray(friendships.userBId, userIds))),
    ]);

    const byRoom = new Map<string, PresenceUpdate[]>();
    const add = (room: string, u: PresenceUpdate) => {
      const list = byRoom.get(room);
      if (list) list.push(u);
      else byRoom.set(room, [u]);
    };
    for (const [userId, status] of batch) add(rooms.user(userId), { userId, status });
    for (const m of memberships) add(rooms.chatPresence(m.chatId), { userId: m.userId, status: batch.get(m.userId)! });
    for (const f of friends) {
      if (batch.has(f.a)) add(rooms.user(f.b), { userId: f.a, status: batch.get(f.a)! });
      if (batch.has(f.b)) add(rooms.user(f.a), { userId: f.b, status: batch.get(f.b)! });
    }
    for (const [room, updates] of byRoom) this.realtime.server.to(room).emit('presence:update', updates);
  }
}
