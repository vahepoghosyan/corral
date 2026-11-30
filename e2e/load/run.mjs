#!/usr/bin/env node
/**
 * Load test, step 2: connect every seeded user over Socket.IO and behave like people do.
 * Run seed.mjs first. Then, against `docker compose up` (try `--scale app=1` and `app=3`):
 *
 *   node e2e/load/run.mjs
 *
 * Each user: one websocket tab (the cookie carries its seeded session), a page load over
 * HTTP (chat list + history), `presence:activity` active/idle cycles, viewing one chat at a
 * time (`chat:open`, `chat:read` while active), switching chats now and then, and sending
 * messages to the chat it views while active.
 *
 * Measured during the steady phase only (the ramp is excluded):
 *   delivery  time from send to `message:new` at every other member's tab   goal: p99 < 3 s
 *   presence  time from an activity change to `presence:update` at watchers  goal: p99 < 2 s
 *   ack       time from `message:send` to the server's ack
 *   http      page-load requests
 * Exits 1 when a goal is missed, a tab fails to connect, or more than 0.1% of sends fail.
 *
 * Settings (env):
 *   LOAD_BASE_URL     http://localhost:8080   nginx in front of the app replicas
 *   LOAD_USERS        all in the plan          connect only the first N seeded users
 *   LOAD_WORKERS      min(8, CPUs)             client threads; one thread cannot parse
 *                                              5,000 tabs' worth of fan-out without skewing latency
 *   LOAD_RAMP         250                      new connections per second (all workers)
 *   LOAD_DURATION     300                      seconds of steady load after everyone is connected
 *   LOAD_MSG_EVERY    120                      mean seconds between messages per active user
 *   LOAD_ACTIVE_MEAN  180                      mean seconds a tab stays active…
 *   LOAD_IDLE_MEAN    90                       …and idle (AFK) before the next change
 *   LOAD_SWITCH_MEAN  300                      mean seconds before opening another chat
 *   LOAD_HTTP         1                        0 = skip the page-load requests
 *   LOAD_DRAIN        10                       seconds to wait for late messages after sending stops
 *   LOAD_MAX_DELIVERY_MS 3000, LOAD_MAX_PRESENCE_MS 2000   p99 goals
 *
 * The client machine needs file descriptors for every socket: `ulimit -n 20000` first.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { io } from 'socket.io-client';

const env = (name, fallback) => (process.env[name] === undefined || process.env[name] === '' ? fallback : Number(process.env[name]));
const CFG = {
  baseUrl: process.env.LOAD_BASE_URL ?? 'http://localhost:8080',
  workers: env('LOAD_WORKERS', Math.max(1, Math.min(8, availableParallelism()))),
  ramp: env('LOAD_RAMP', 250),
  duration: env('LOAD_DURATION', 300),
  msgEvery: env('LOAD_MSG_EVERY', 120),
  activeMean: env('LOAD_ACTIVE_MEAN', 180),
  idleMean: env('LOAD_IDLE_MEAN', 90),
  switchMean: env('LOAD_SWITCH_MEAN', 300),
  http: env('LOAD_HTTP', 1) === 1,
  drain: env('LOAD_DRAIN', 10),
  maxDelivery: env('LOAD_MAX_DELIVERY_MS', 3000),
  maxPresence: env('LOAD_MAX_PRESENCE_MS', 2000),
};

// ---------------------------------------------------------------------------
// Latency histogram: 5 ms buckets to 1 s, 50 ms to 10 s, 500 ms to 60 s. Mergeable.
const BUCKETS = 481;
const bucketOf = (ms) =>
  ms < 0 ? 0 : ms < 1000 ? Math.floor(ms / 5) : ms < 10_000 ? 200 + Math.floor((ms - 1000) / 50) : ms < 60_000 ? 380 + Math.floor((ms - 10_000) / 500) : 480;
const upperOf = (b) => (b < 200 ? (b + 1) * 5 : b < 380 ? 1000 + (b - 199) * 50 : b < 480 ? 10_000 + (b - 379) * 500 : Infinity);

class Hist {
  constructor() {
    this.counts = new Array(BUCKETS).fill(0);
    this.n = 0;
    this.max = 0;
  }
  add(ms) {
    this.counts[bucketOf(ms)]++;
    this.n++;
    if (ms > this.max) this.max = ms;
  }
  merge(o) {
    for (let i = 0; i < BUCKETS; i++) this.counts[i] += o.counts[i];
    this.n += o.n;
    this.max = Math.max(this.max, o.max);
  }
  /** Upper bound of the bucket holding the p-th percentile (conservative). */
  pct(p) {
    if (!this.n) return NaN;
    const target = Math.ceil((p / 100) * this.n);
    let seen = 0;
    for (let i = 0; i < BUCKETS; i++) if ((seen += this.counts[i]) >= target) return Math.round(Math.min(upperOf(i), this.max));
    return Math.round(this.max);
  }
  static from(o) {
    return Object.assign(new Hist(), o);
  }
}

const COUNTERS = ['connected', 'connectFail', 'disconnects', 'sent', 'sendFail', 'expected', 'delivered', 'presenceSeen', 'httpFail'];
const HISTS = ['delivery', 'presence', 'ack', 'http', 'connect'];
const emptyStats = () => ({ ...Object.fromEntries(COUNTERS.map((c) => [c, 0])), ...Object.fromEntries(HISTS.map((h) => [h, new Hist()])) });

// ===========================================================================
if (isMainThread) {
  const PLAN_FILE = join(dirname(fileURLToPath(import.meta.url)), '.plan.json');
  if (!existsSync(PLAN_FILE)) {
    console.error('No plan found. Seed first: node e2e/load/seed.mjs');
    process.exit(1);
  }
  const plan = JSON.parse(readFileSync(PLAN_FILE, 'utf8'));
  const total = Math.min(env('LOAD_USERS', plan.users.length), plan.users.length);
  const W = Math.min(CFG.workers, total);
  console.log(
    `Corral load test → ${CFG.baseUrl}\n` +
      `${total} users, ${W} client threads, ramp ${CFG.ramp}/s, steady ${CFG.duration}s, ` +
      `1 message per ${CFG.msgEvery}s per active user, active ~${CFG.activeMean}s / idle ~${CFG.idleMean}s\n`,
  );

  const workers = [];
  const ready = new Set();
  let window = emptyStats(); // since the last progress line
  let steady = null; // stats for the measured phase
  const all = emptyStats(); // whole run (connect errors, connect times)
  let phase = 'ramp';
  const started = Date.now();
  let connectedNow = 0;
  const connectedBy = new Array(W).fill(0);

  const broadcast = (msg) => workers.forEach((w) => w.postMessage(msg));
  const absorb = (into, s) => {
    for (const c of COUNTERS) into[c] += s[c];
    for (const h of HISTS) into[h].merge(Hist.from(s[h]));
  };

  for (let w = 0; w < W; w++) {
    const from = Math.floor((w * total) / W);
    const to = Math.floor(((w + 1) * total) / W);
    const worker = new Worker(new URL(import.meta.url), { workerData: { w, from, to, total, plan, cfg: { ...CFG, ramp: CFG.ramp / W } } });
    worker.on('message', (m) => {
      if (m.type === 'stats') {
        absorb(window, m.stats);
        absorb(all, m.stats);
        if (steady) absorb(steady, m.stats);
        connectedBy[w] = m.connectedNow;
        connectedNow = connectedBy.reduce((a, b) => a + b, 0);
      } else if (m.type === 'ramped') {
        ready.add(w);
        if (ready.size === W) startSteady();
      } else if (m.type === 'final') {
        absorb(all, m.stats);
        if (steady) absorb(steady, m.stats);
        finals++;
        if (finals === W) finish();
      }
    });
    worker.on('error', (e) => {
      console.error(`worker ${w} crashed:`, e);
      process.exit(2);
    });
    workers.push(worker);
  }
  let finals = 0;

  const fmt = (h) => (h.n ? `p50 ${h.pct(50)} p95 ${h.pct(95)} p99 ${h.pct(99)} max ${Math.round(h.max)} ms (n=${h.n})` : 'no samples');
  const short = (h) => (h.n ? `p95 ${h.pct(95)}ms` : '-');
  const progress = setInterval(() => {
    const s = window;
    const t = Math.round((Date.now() - started) / 1000);
    console.log(
      `[${String(t).padStart(4)}s ${phase.padEnd(6)}] tabs ${connectedNow}/${total}` +
        (s.connectFail ? ` (connect errors ${s.connectFail})` : '') +
        ` | sent ${(s.sent / 5).toFixed(1)}/s ack ${short(s.ack)}` +
        ` | delivered ${(s.delivered / 5).toFixed(0)}/s ${short(s.delivery)}` +
        ` | presence ${short(s.presence)}` +
        (s.sendFail ? ` | send errors ${s.sendFail}` : '') +
        (s.disconnects ? ` | disconnects ${s.disconnects}` : '') +
        (s.httpFail ? ` | http errors ${s.httpFail}` : ''),
    );
    window = emptyStats();
  }, 5000);

  // Do not wait forever for stragglers: start after the ramp time plus a minute.
  const rampDeadline = setTimeout(() => {
    if (phase === 'ramp') {
      console.log(`Not every tab connected (${connectedNow}/${total}); starting the steady phase anyway.`);
      startSteady();
    }
  }, (total / CFG.ramp) * 1000 + 60_000);

  function startSteady() {
    if (phase !== 'ramp') return;
    clearTimeout(rampDeadline);
    phase = 'steady';
    steady = emptyStats();
    const until = Date.now() + CFG.duration * 1000;
    console.log(`\nAll tabs connected after ${((Date.now() - started) / 1000).toFixed(1)}s. Measuring for ${CFG.duration}s…\n`);
    broadcast({ type: 'steady', at: Date.now(), until });
    setTimeout(() => {
      phase = 'drain';
      broadcast({ type: 'stop-sending' });
      // Let in-flight messages and presence batches arrive.
      setTimeout(() => broadcast({ type: 'report' }), CFG.drain * 1000);
    }, CFG.duration * 1000);
  }

  function finish() {
    clearInterval(progress);
    const s = steady ?? emptyStats();
    const ratio = s.expected ? s.delivered / s.expected : 1;
    const sendFailRate = s.sent + s.sendFail ? s.sendFail / (s.sent + s.sendFail) : 0;
    const checks = [
      [`all ${total} tabs connected`, all.connectFail === 0 && connectedNow === total, `${connectedNow} connected, ${all.connectFail} connect errors`],
      [`delivery p99 < ${CFG.maxDelivery} ms`, s.delivery.n > 0 && s.delivery.pct(99) < CFG.maxDelivery, `p99 ${s.delivery.pct(99)} ms`],
      [`presence p99 < ${CFG.maxPresence} ms`, s.presence.n > 0 && s.presence.pct(99) < CFG.maxPresence, `p99 ${s.presence.pct(99)} ms`],
      ['send errors ≤ 0.1%', sendFailRate <= 0.001, `${s.sendFail} of ${s.sent + s.sendFail}`],
    ];
    console.log(`
──────── Steady phase (${CFG.duration}s, ${total} users) ────────
messages sent     ${s.sent} (${(s.sent / CFG.duration).toFixed(1)}/s), ${s.sendFail} failed or unacknowledged after 60 s
send → ack        ${fmt(s.ack)}
send → delivered  ${fmt(s.delivery)}
deliveries        ${s.delivered} of ~${s.expected} expected (${(ratio * 100).toFixed(2)}%; arriving after the drain counts as missing)
presence change   ${fmt(s.presence)}
page-load HTTP    ${fmt(s.http)}, ${s.httpFail} failed
disconnects       ${all.disconnects} (whole run)
tab connect time  ${fmt(all.connect)} (ramp)
`);
    let pass = true;
    for (const [name, ok, detail] of checks) {
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(28)} ${detail}`);
      pass &&= ok;
    }
    broadcast({ type: 'close' });
    setTimeout(() => process.exit(pass ? 0 : 1), 1000);
  }

  process.on('SIGINT', () => {
    console.log('\nInterrupted: reporting what was measured so far.');
    if (phase === 'ramp') startSteady();
    broadcast({ type: 'stop-sending' });
    broadcast({ type: 'report' });
  });
}

// ===========================================================================
else {
  const { w, from, to, plan, cfg } = workerData;
  const exp = (meanSec) => -Math.log(1 - Math.random()) * meanSec * 1000;
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  let stats = emptyStats();
  let connectStats = new Hist(); // whole run, reported at the end
  let steadyAt = Infinity;
  let sendUntil = 0;
  let closing = false;

  const chatById = new Map(plan.chats.map((c) => [c.id, c]));
  const chatsOf = new Map();
  for (const c of plan.chats) for (const m of c.members) if (m >= from && m < to) (chatsOf.get(m) ?? chatsOf.set(m, []).get(m)).push(c);

  /** Last activity change this thread made per user id, to time the presence fan-out. */
  const lastChange = new Map();
  const tabs = [];

  /** Rough mix of where people look: mostly mid-size rooms, some big, small and direct chats. */
  function chooseChat(i) {
    const mine = chatsOf.get(i) ?? [];
    const by = (k) => mine.filter((c) => c.kind === k);
    const r = Math.random();
    const kind = r < 0.5 ? 'mid' : r < 0.7 ? 'big' : r < 0.9 ? 'small' : 'direct';
    return pick(by(kind).length ? by(kind) : mine);
  }

  async function http(tab, path) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${cfg.baseUrl}/api${path}`, { headers: { cookie: `sid=${encodeURIComponent(tab.user.token)}`, 'user-agent': 'corral-load-test' } });
      await res.arrayBuffer();
      if (!res.ok) throw new Error(String(res.status));
      stats.http.add(performance.now() - t0);
    } catch {
      stats.httpFail++;
    }
  }

  function setActivity(tab, active) {
    tab.active = active;
    if (!tab.socket.connected) return;
    lastChange.set(tab.user.id, { status: active ? 'online' : 'afk', at: Date.now() });
    tab.socket.emit('presence:activity', active ? 'active' : 'idle');
  }

  function openChat(tab, chat) {
    if (tab.viewing) tab.socket.emit('chat:close', { chatId: tab.viewing.id });
    tab.viewing = chat;
    tab.socket.emit('chat:open', { chatId: chat.id }, () => {});
    if (cfg.http) void http(tab, `/chats/${chat.id}/messages?limit=50`);
  }

  function send(tab) {
    const chat = tab.viewing;
    const sentAt = Date.now();
    const t0 = performance.now();
    const inSteady = sentAt >= steadyAt && sentAt < sendUntil;
    // Expected deliveries are counted at send time: a message whose ack times out may still
    // be stored and delivered later. Only an explicit rejection means it never will be.
    if (inSteady) stats.expected += chat.members.length - 1;
    tab.socket
      .timeout(60_000)
      .emit('message:send', { chatId: chat.id, clientId: randomUUID(), body: `lt ${sentAt} ${tab.i} the quick brown fox jumps over the lazy dog` }, (err, res) => {
        if (!inSteady) return;
        if (err) return void stats.sendFail++; // no ack within 60 s
        if (!res?.ok) {
          stats.expected -= chat.members.length - 1;
          return void stats.sendFail++;
        }
        stats.sent++;
        stats.ack.add(performance.now() - t0);
      });
  }

  function schedule(tab, key, delayMs, fn) {
    clearTimeout(tab.timers[key]);
    tab.timers[key] = setTimeout(() => {
      if (!closing) fn();
    }, delayMs);
  }

  function loopActivity(tab) {
    schedule(tab, 'activity', exp(tab.active ? cfg.activeMean : cfg.idleMean), () => {
      setActivity(tab, !tab.active);
      loopActivity(tab);
    });
  }
  function loopSend(tab) {
    schedule(tab, 'send', exp(cfg.msgEvery), () => {
      if (tab.active && tab.socket.connected && Date.now() < sendUntil) send(tab);
      loopSend(tab);
    });
  }
  function loopSwitch(tab) {
    schedule(tab, 'switch', exp(cfg.switchMean), () => {
      if (tab.socket.connected) openChat(tab, chooseChat(tab.i));
      loopSwitch(tab);
    });
  }

  function connect(i) {
    const user = plan.users[i];
    const t0 = performance.now();
    const socket = io(cfg.baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: { cookie: `sid=${encodeURIComponent(user.token)}`, 'user-agent': 'corral-load-test' },
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    const tab = { i, user, socket, active: true, viewing: null, timers: {}, seen: new Map(), readTimer: null, everConnected: false };
    tabs.push(tab);

    socket.on('connect', () => {
      if (!tab.everConnected) {
        tab.everConnected = true;
        connectStats.add(performance.now() - t0);
        stats.connected++;
      }
      tab.active = true;
      lastChange.set(user.id, { status: 'online', at: Date.now() });
      socket.emit('presence:activity', 'active');
      if (cfg.http) {
        void http(tab, '/auth/me');
        void http(tab, '/chats');
      }
      tab.viewing = null;
      openChat(tab, tab.home ?? (tab.home = chooseChat(i)));
      loopActivity(tab);
      loopSwitch(tab);
      if (!tab.timers.send) loopSend(tab);
    });
    socket.on('connect_error', () => {
      if (!tab.everConnected) stats.connectFail++;
    });
    socket.on('disconnect', () => {
      if (!closing) stats.disconnects++;
    });

    socket.on('message:new', (m) => {
      const now = Date.now();
      if (m.author?.id !== user.id && m.body.startsWith('lt ')) {
        const sentAt = Number(m.body.slice(3, m.body.indexOf(' ', 3)));
        if (sentAt >= steadyAt && sentAt < sendUntil) {
          stats.delivered++;
          stats.delivery.add(now - sentAt);
        }
      }
      // The web client marks what it shows as read; debounce like a person scrolling.
      if (tab.active && tab.viewing?.id === m.chatId) {
        clearTimeout(tab.readTimer);
        tab.readTimer = setTimeout(() => socket.emit('chat:read', { chatId: m.chatId, lastReadMessageId: m.id }), 1000);
      }
    });

    socket.on('presence:update', (updates) => {
      const now = Date.now();
      for (const u of updates) {
        if (u.userId === user.id) continue;
        const lc = lastChange.get(u.userId);
        if (!lc || lc.status !== u.status || now - lc.at > 30_000 || lc.at < steadyAt) continue;
        if (tab.seen.get(u.userId) === lc.at) continue; // same change through a second room
        tab.seen.set(u.userId, lc.at);
        stats.presenceSeen++;
        stats.presence.add(now - lc.at);
      }
    });
    return tab;
  }

  // Ramp: connect our slice at cfg.ramp per second.
  let next = from;
  const perTick = Math.max(1, Math.round(cfg.ramp / 20));
  const ramp = setInterval(() => {
    for (let k = 0; k < perTick && next < to; k++) connect(next++);
    if (next >= to) {
      clearInterval(ramp);
      const wait = setInterval(() => {
        if (tabs.every((t) => t.socket.connected)) {
          clearInterval(wait);
          parentPort.postMessage({ type: 'ramped' });
        }
      }, 250);
    }
  }, 50);

  const flush = () => {
    const out = stats;
    stats = emptyStats();
    return out;
  };
  const connectedNow = () => tabs.reduce((n, t) => n + (t.socket.connected ? 1 : 0), 0);
  const ticker = setInterval(() => parentPort.postMessage({ type: 'stats', stats: flush(), connectedNow: connectedNow() }), 1000);

  parentPort.on('message', (m) => {
    if (m.type === 'steady') {
      steadyAt = m.at;
      sendUntil = m.until;
    } else if (m.type === 'stop-sending') {
      sendUntil = Math.min(sendUntil, Date.now());
    } else if (m.type === 'report') {
      clearInterval(ticker);
      const out = flush();
      out.connect = connectStats;
      parentPort.postMessage({ type: 'final', stats: out });
    } else if (m.type === 'close') {
      closing = true;
      clearInterval(ramp);
      for (const t of tabs) {
        Object.values(t.timers).forEach(clearTimeout);
        clearTimeout(t.readTimer);
        t.socket.close();
      }
      setTimeout(() => process.exit(0), 200);
    }
  });
  void w;
}
