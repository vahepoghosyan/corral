/**
 * Demo data. Idempotent: does nothing if the demo users already exist.
 * All demo users have the password "password123".
 *
 *   alice  owns #general (public), #engineering (public), #core-team (private)
 *   bob    friend of alice, has a direct chat with her
 *   carol, dave  members of #general; dave is admin of #engineering
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { hashPassword } from '../common/password';
import * as s from './schema';

const DEMO_PASSWORD = 'password123';

export async function seed(pool: Pool) {
  const db = drizzle(pool, { schema: s });

  const existing = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, 'alice@example.com'));
  if (existing.length > 0) {
    console.log('[seed] demo data already present, skipping');
    return;
  }

  await db.transaction(async (tx) => {
    const passwordHash = await hashPassword(DEMO_PASSWORD);
    const [alice, bob, carol, dave] = await tx
      .insert(s.users)
      .values(
        ['alice', 'bob', 'carol', 'dave'].map((username) => ({
          username,
          email: `${username}@example.com`,
          passwordHash,
        })),
      )
      .returning();

    const [general, engineering, coreTeam] = await tx
      .insert(s.chats)
      .values([
        { type: 'room' as const, name: 'general', description: 'Everything and nothing', visibility: 'public' as const, ownerId: alice.id },
        { type: 'room' as const, name: 'engineering', description: 'Backend + frontend discussions', visibility: 'public' as const, ownerId: alice.id },
        { type: 'room' as const, name: 'core-team', description: 'Private room for the core team', visibility: 'private' as const, ownerId: alice.id },
      ])
      .returning();

    const [a, b] = [alice.id, bob.id].sort();
    const [direct] = await tx
      .insert(s.chats)
      .values({ type: 'direct', directKey: `${a}:${b}` })
      .returning();

    await tx.insert(s.chatMembers).values([
      { chatId: general.id, userId: alice.id, role: 'owner' },
      { chatId: general.id, userId: bob.id },
      { chatId: general.id, userId: carol.id },
      { chatId: general.id, userId: dave.id },
      { chatId: engineering.id, userId: alice.id, role: 'owner' },
      { chatId: engineering.id, userId: dave.id, role: 'admin' },
      { chatId: engineering.id, userId: bob.id },
      { chatId: coreTeam.id, userId: alice.id, role: 'owner' },
      { chatId: coreTeam.id, userId: bob.id },
      { chatId: direct.id, userId: alice.id },
      { chatId: direct.id, userId: bob.id },
    ]);

    await tx.insert(s.friendships).values({ userAId: a, userBId: b });

    const [hello] = await tx
      .insert(s.messages)
      .values({ chatId: general.id, authorId: bob.id, body: 'Hello team' })
      .returning();
    await tx.insert(s.messages).values([
      { chatId: general.id, authorId: alice.id, body: 'Welcome to #general!' },
      { chatId: general.id, authorId: carol.id, body: 'Hi Bob', replyToId: hello.id },
      { chatId: engineering.id, authorId: dave.id, body: 'Standup in 5 minutes' },
      { chatId: direct.id, authorId: alice.id, body: 'Hey Bob, got a minute?' },
    ]);
  });

  console.log('[seed] demo data created (users alice/bob/carol/dave, password "password123")');
}

if (require.main === module) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  seed(pool)
    .catch((err) => {
      console.error('[seed] failed', err);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
