import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, ne, type SQL } from 'drizzle-orm';
import Redis from 'ioredis';
import type { SessionDto } from '@corral/shared';
import { readCookie } from '../../common/cookies';
import type { AuthContext } from '../../common/auth-context';
import { hashToken, randomToken } from '../../common/tokens';
import { AppConfig } from '../../config/app-config';
import { Db, InjectDb } from '../../database/database.module';
import { sessions } from '../../database/schema';
import { RealtimeService } from '../../realtime/realtime.service';
import { SocketAuthenticator } from '../../realtime/socket-authenticator';
import { REDIS } from '../../redis/redis.module';

/** How long a resolved session is cached in Redis. Revocation deletes the entry right away. */
const CACHE_TTL_SEC = 300;
/** `last_seen_at` is written at most this often per session. */
const TOUCH_EVERY_SEC = 60;

interface CachedSession {
  sessionId: string;
  userId: string;
  expiresAt: number;
}

const cacheKey = (tokenHash: string) => `session:${tokenHash}`;

/**
 * Sessions are rows in Postgres (2.2.4); the cookie carries a random token and
 * only its hash is stored. Lookups go through a Redis cache shared by every replica.
 */
@Injectable()
export class SessionsService implements SocketAuthenticator {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly config: AppConfig,
    private readonly realtime: RealtimeService,
  ) {}

  /** Creates a session and returns the raw token for the cookie (never stored). */
  async create(userId: string, meta: { userAgent?: string; ip?: string }): Promise<{ token: string; expiresAt: Date }> {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + this.config.get('SESSION_TTL_DAYS') * 86_400_000);
    await this.db.insert(sessions).values({
      userId,
      tokenHash: hashToken(token),
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
      ip: meta.ip ?? null,
      expiresAt,
    });
    return { token, expiresAt };
  }

  /** Token from the cookie → who is signed in, or null if missing/expired/revoked. */
  async resolve(token: string | undefined): Promise<AuthContext | null> {
    if (!token) return null;
    const tokenHash = hashToken(token);

    let found: CachedSession | null = null;
    const cached = await this.redis.get(cacheKey(tokenHash));
    if (cached) {
      found = JSON.parse(cached) as CachedSession;
    } else {
      const [row] = await this.db
        .select({ id: sessions.id, userId: sessions.userId, expiresAt: sessions.expiresAt })
        .from(sessions)
        .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())));
      if (row) {
        found = { sessionId: row.id, userId: row.userId, expiresAt: row.expiresAt.getTime() };
        const ttl = Math.min(CACHE_TTL_SEC, Math.ceil((found.expiresAt - Date.now()) / 1000));
        if (ttl > 0) await this.redis.set(cacheKey(tokenHash), JSON.stringify(found), 'EX', ttl);
      }
    }
    if (!found || found.expiresAt <= Date.now()) return null;

    void this.touch(found.sessionId);
    return { userId: found.userId, sessionId: found.sessionId };
  }

  /** SocketAuthenticator: the handshake carries the same httpOnly cookie as HTTP requests. */
  authenticate(cookieHeader: string | undefined) {
    return this.resolve(readCookie(cookieHeader, this.config.get('SESSION_COOKIE_NAME')));
  }

  async list(auth: AuthContext): Promise<SessionDto[]> {
    const rows = await this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, auth.userId), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sessions.lastSeenAt));
    return rows.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      ip: s.ip,
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      current: s.id === auth.sessionId,
    }));
  }

  /** Revokes one of the user's sessions. 404 if it is not theirs. */
  async revoke(userId: string, sessionId: string): Promise<void> {
    const n = await this.revokeWhere(and(eq(sessions.userId, userId), eq(sessions.id, sessionId))!);
    if (n === 0) throw new NotFoundException('Session not found');
  }

  /** Signs out every other browser (sessions screen, password change). */
  revokeOthers(userId: string, keepSessionId: string): Promise<number> {
    return this.revokeWhere(and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId))!);
  }

  /** Signs out everywhere (password reset). */
  revokeAll(userId: string): Promise<number> {
    return this.revokeWhere(eq(sessions.userId, userId));
  }

  private async revokeWhere(where: SQL): Promise<number> {
    const removed = await this.db.delete(sessions).where(where).returning({ id: sessions.id, tokenHash: sessions.tokenHash });
    if (removed.length === 0) return 0;
    // Persist first, then drop caches and live sockets on every replica.
    await this.redis.del(...removed.map((r) => cacheKey(r.tokenHash)));
    this.realtime.revokeSessions(removed.map((r) => r.id));
    return removed.length;
  }

  private async touch(sessionId: string) {
    try {
      const first = await this.redis.set(`session-touch:${sessionId}`, '1', 'EX', TOUCH_EVERY_SEC, 'NX');
      if (first) await this.db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, sessionId));
    } catch (err) {
      this.logger.warn(`touch failed: ${(err as Error).message}`);
    }
  }
}
