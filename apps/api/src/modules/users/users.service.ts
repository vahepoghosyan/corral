import { Injectable } from '@nestjs/common';
import { and, asc, eq, ilike, inArray, ne, sql } from 'drizzle-orm';
import type { MeDto, UserDto } from '@corral/shared';
import { Db, InjectDb } from '../../database/database.module';
import { users } from '../../database/schema';

const USER_SEARCH_LIMIT = 8;

export type UserRow = typeof users.$inferSelect;

export function toUserDto(u: Pick<UserRow, 'id' | 'username' | 'avatarVersion'>): UserDto {
  return { id: u.id, username: u.username, avatar: u.avatarVersion ?? null };
}

export function toMeDto(u: UserRow): MeDto {
  return { id: u.id, username: u.username, avatar: u.avatarVersion ?? null, email: u.email, createdAt: u.createdAt.toISOString() };
}

@Injectable()
export class UsersService {
  constructor(@InjectDb() private readonly db: Db) {}

  async findById(id: string): Promise<UserRow | undefined> {
    const [u] = await this.db.select().from(users).where(eq(users.id, id));
    return u;
  }

  async findByEmail(email: string): Promise<UserRow | undefined> {
    const [u] = await this.db.select().from(users).where(eq(users.email, email.toLowerCase()));
    return u;
  }

  async findByUsername(username: string): Promise<UserRow | undefined> {
    const [u] = await this.db
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = lower(${username})`);
    return u;
  }

  /**
   * Username autocomplete (invite dialog): case-insensitive substring match, prefix matches
   * first, excluding the caller. Usernames are public within the app, emails never leave.
   */
  async search(q: string, excludeId: string, limit = USER_SEARCH_LIMIT): Promise<UserDto[]> {
    const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`);
    return this.db
      .select({ id: users.id, username: users.username, avatar: users.avatarVersion })
      .from(users)
      .where(and(ilike(users.username, `%${escaped}%`), ne(users.id, excludeId)))
      .orderBy(sql`lower(${users.username}) like lower(${`${escaped}%`}) desc`, asc(sql`lower(${users.username})`))
      .limit(limit);
  }

  async findManyByIds(ids: string[]): Promise<UserDto[]> {
    if (ids.length === 0) return [];
    return this.db.select({ id: users.id, username: users.username, avatar: users.avatarVersion }).from(users).where(inArray(users.id, ids));
  }
}
