#!/usr/bin/env node
/**
 * Load test, step 1: create N users with ready sessions, plus realistic rooms, friends and
 * direct chats, straight in Postgres (registration is rate limited to 20 per IP per hour).
 *
 *   node e2e/load/seed.mjs            # 5,000 users (LOAD_USERS to change)
 *   node e2e/load/seed.mjs --clean    # delete everything a previous seed created
 *
 * Writes e2e/load/.plan.json (git-ignored): user ids, session tokens and chat membership,
 * read by run.mjs. Tokens are random per seed; only their SHA-256 is stored, as the app does.
 *
 * SQL goes through `docker compose exec -T postgres psql` (LOAD_PSQL overrides the command),
 * so no Postgres port has to be published. Everything it creates is tagged:
 * emails `*@load.test`, usernames `lt_*`, room names `lt-*`.
 *
 * Shape (per user): 1 big public room (1,000 members, the per-room maximum), 2 mid public
 * rooms (~100 members), 1 small private room (8 members), 6 friends and 2 direct chats.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PLAN_FILE = join(here, '.plan.json');
const PSQL = process.env.LOAD_PSQL ?? 'docker compose exec -T postgres psql -U corral -d corral -v ON_ERROR_STOP=1 -q';

const CLEAN_SQL = `
BEGIN;
-- Direct chats have no owner, so they are not removed by the user cascade.
DELETE FROM chats WHERE id IN (
  SELECT cm.chat_id FROM chat_members cm JOIN users u ON u.id = cm.user_id WHERE u.email LIKE '%@load.test');
DELETE FROM users WHERE email LIKE '%@load.test';
COMMIT;
`;

function psql(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(PSQL, { shell: true, stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`psql exited with ${code}`))));
    child.stdin.end(sql);
  });
}

const hashToken = (t) => createHash('sha256').update(t).digest('hex');

/** COPY block: rows are arrays of plain values (no tabs/newlines/backslashes in our data). */
function copy(table, cols, rows) {
  const body = rows.map((r) => r.map((v) => (v === null ? '\\N' : String(v))).join('\t')).join('\n');
  return `COPY ${table} (${cols.join(', ')}) FROM STDIN;\n${body}\n\\.\n`;
}

function buildPlan(n) {
  const runId = randomBytes(3).toString('hex');
  const users = Array.from({ length: n }, (_, i) => {
    const token = `lt.${randomBytes(32).toString('base64url')}`;
    return { i, id: randomUUID(), username: `lt_${runId}_${i}`, email: `lt_${runId}_${i}@load.test`, token };
  });

  /** chat: { id, kind: 'big'|'mid'|'small'|'direct', name?, members: number[] (user indexes) } */
  const chats = [];
  const room = (kind, idx, visibility) => {
    const c = { id: randomUUID(), kind, name: `lt-${runId}-${kind}-${idx}`, visibility, members: [] };
    chats.push(c);
    return c;
  };
  const big = Array.from({ length: Math.ceil(n / 1000) }, (_, k) => room('big', k, 'public'));
  const midCount = Math.max(1, Math.round(n / 50));
  const mid = Array.from({ length: midCount }, (_, k) => room('mid', k, 'public'));
  const small = Array.from({ length: Math.ceil(n / 8) }, (_, k) => room('small', k, 'private'));

  for (let i = 0; i < n; i++) {
    big[i % big.length].members.push(i);
    const m1 = i % midCount;
    const m2 = (i * 7 + 3) % midCount;
    mid[m1].members.push(i);
    if (m2 !== m1) mid[m2].members.push(i);
    small[Math.floor(i / 8)].members.push(i);
  }

  // Friends: i ~ i+1, i+2, i+3 (6 each). Direct chat with i+1 (2 each).
  const friends = [];
  for (let i = 0; i < n; i++) {
    for (let d = 1; d <= 3 && d < n; d++) friends.push([i, (i + d) % n]);
    if (n > 1 && !(n === 2 && i === 1)) chats.push({ id: randomUUID(), kind: 'direct', members: [i, (i + 1) % n] });
  }
  return { runId, createdAt: new Date().toISOString(), users, chats: chats.filter((c) => c.members.length > 0), friends };
}

function planSql(plan) {
  const { users, chats, friends } = plan;
  const uid = (i) => users[i].id;
  let sql = 'BEGIN;\n';
  sql += copy(
    'users',
    ['id', 'email', 'username', 'password_hash'],
    // No usable password: load-test users only sign in through their seeded session.
    users.map((u) => [u.id, u.email, u.username, 'load-test-no-password']),
  );
  sql += copy(
    'sessions',
    ['user_id', 'token_hash', 'user_agent', 'ip', 'expires_at'],
    users.map((u) => [u.id, hashToken(u.token), 'corral-load-test', '127.0.0.1', new Date(Date.now() + 2 * 86_400_000).toISOString()]),
  );
  sql += copy(
    'chats',
    ['id', 'type', 'name', 'description', 'visibility', 'owner_id', 'direct_key'],
    chats.map((c) =>
      c.kind === 'direct'
        ? [c.id, 'direct', null, '', null, null, [uid(c.members[0]), uid(c.members[1])].sort().join(':')]
        : [c.id, 'room', c.name, 'load test', c.visibility, uid(c.members[0]), null],
    ),
  );
  const memberRows = [];
  for (const c of chats) {
    c.members.forEach((m, k) => memberRows.push([c.id, uid(m), c.kind !== 'direct' && k === 0 ? 'owner' : 'member']));
  }
  sql += copy('chat_members', ['chat_id', 'user_id', 'role'], memberRows);
  const seen = new Set();
  const friendRows = [];
  for (const [a, b] of friends) {
    const [x, y] = [uid(a), uid(b)].sort();
    if (x === y || seen.has(`${x}${y}`)) continue;
    seen.add(`${x}${y}`);
    friendRows.push([x, y]);
  }
  sql += copy('friendships', ['user_a_id', 'user_b_id'], friendRows);
  sql += 'COMMIT;\n';
  return { sql, members: memberRows.length, friendships: friendRows.length };
}

async function main() {
  if (process.argv.includes('--clean')) {
    await psql(CLEAN_SQL);
    if (existsSync(PLAN_FILE)) rmSync(PLAN_FILE);
    console.log('Removed all load-test users, rooms, direct chats and messages.');
    return;
  }
  const n = Number(process.env.LOAD_USERS ?? 5000);
  if (!Number.isInteger(n) || n < 2) throw new Error('LOAD_USERS must be an integer ≥ 2');

  console.log('Removing data from any previous seed…');
  await psql(CLEAN_SQL);
  const plan = buildPlan(n);
  const { sql, members, friendships } = planSql(plan);
  const t0 = Date.now();
  await psql(sql);
  // The plan holds live session tokens: keep it private to this machine.
  writeFileSync(PLAN_FILE, JSON.stringify(plan), { mode: 0o600 });
  const kinds = Object.groupBy(plan.chats, (c) => c.kind);
  console.log(
    `Seeded ${n} users in ${Date.now() - t0} ms: ` +
      Object.entries(kinds)
        .map(([k, v]) => `${v.length} ${k}`)
        .join(', ') +
      ` chats, ${members} memberships, ${friendships} friendships.\nPlan: ${PLAN_FILE}`,
  );
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
