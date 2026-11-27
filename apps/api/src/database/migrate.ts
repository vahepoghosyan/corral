/**
 * Applies SQL migrations from ./drizzle. Run as a one-shot container before the
 * app replicas start, so several replicas never race on migrations.
 * With SEED_DEMO=true it then loads demo data (idempotent).
 */
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { seed } from './seed';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');

  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: join(__dirname, '../../drizzle') });
    console.log('[migrate] migrations applied');

    if (process.env.SEED_DEMO === 'true' || process.env.SEED_DEMO === '1') {
      await seed(pool);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[migrate] failed', err);
  process.exit(1);
});
