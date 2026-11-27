import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, type Locator, type Page } from '@playwright/test';
import type { AttachmentDto, ChatSummaryDto, FriendRequestsDto, MessageDto } from '@corral/shared';
import type { Tab } from '../support/api';
import { cast, chartPng, click, composer, details, hover, sidebar, signIn, type, withCursor, type Person } from './stage';

/**
 * A vertical (9:16) product reel → docs/demo/corral-reel.mp4. `npm run demo:reel`
 *
 * 1. Record ONE window (Mia's, already signed in) with Chrome's screencast at 2x, while the rest
 *    of the cast acts offstage through the API/sockets. Every action logs a camera cue.
 * 2. Render frame by frame in a 1080×1920 "director" page: an eased virtual camera that zooms in
 *    on each action (with a punch-in on clicks), animated captions, intro/outro cards.
 * 3. Encode with ffmpeg.
 */

const VIEW = { width: 1100, height: 1000 }; // desktop layout (> 900px), near-square for a tall frame
const OUT = { width: 1080, height: 1920, fps: 30 };
const WORK = resolve(__dirname, '../demo-output/reel');
const FRAMES = resolve(WORK, 'src');
const RENDER = resolve(WORK, 'out');
const DOCS = resolve(__dirname, '../../docs/demo');
const FONTS = resolve(__dirname, '../../node_modules/@fontsource');

interface Cue {
  t: number; // seconds since recording start
  x: number; // camera centre, app CSS px
  y: number;
  z: number; // 1 = whole app fits the width
}
interface Caption {
  t: number;
  end: number;
  text: string;
  sub?: string;
}

const say = async (tab: Tab, chatId: string, body: string, extra: object = {}): Promise<MessageDto> => {
  const res = await tab.ask<{ ok: true; data: MessageDto } | { ok: false; error: string }>('message:send', {
    chatId,
    body,
    clientId: crypto.randomUUID(),
    ...extra,
  });
  if (!res.ok) throw new Error(res.error);
  return res.data;
};
/** Creates `name`, or name-2, name-3… when an earlier run already took it. */
const createRoom = async (p: Person, name: string, description: string) => {
  for (let n = 1; n < 50; n++) {
    const res = await p.api.post('/rooms', { name: n === 1 ? name : `${name}-${n}`, description, visibility: 'public' });
    if (res.status() !== 409) return p.api.json<ChatSummaryDto>(res);
  }
  throw new Error(`no free room name for ${name}`);
};
const online = async (p: Person, activity: 'active' | 'idle') => {
  const tab = await p.api.tab();
  tab.emit('presence:activity', activity);
  return tab;
};

test('product reel', async ({ browser }) => {
  test.setTimeout(420_000);
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  mkdirSync(RENDER, { recursive: true });
  mkdirSync(DOCS, { recursive: true });

  // ── Offstage setup ───────────────────────────────────────────────────────────
  const { mia, jonas, sana, ivo } = await cast(['mia', 'jonas', 'sana', 'ivo'] as const);
  const room = await createRoom(mia, 'launch-day', 'Release coordination for Friday');
  const ops = await createRoom(sana, 'ops', 'Deploys and incidents');
  for (const p of [jonas, sana, ivo]) await p.api.json(p.api.post(`/rooms/${room.id}/join`));
  await mia.api.json(mia.api.post(`/rooms/${ops.id}/join`));
  await mia.api.json(mia.api.put(`/rooms/${room.id}/admins/${jonas.me.id}`));
  await jonas.api.json(jonas.api.post('/contacts/requests', { userId: mia.me.id }));
  const reqs = await mia.api.json<FriendRequestsDto>(mia.api.get('/contacts/requests'));
  await mia.api.json(mia.api.post(`/contacts/requests/${reqs.incoming[0].id}/accept`));

  const [tm, tj, ts] = [await online(mia, 'active'), await online(jonas, 'active'), await online(sana, 'active')];
  await say(tj, room.id, 'Morning! Release checklist is pinned.');
  await say(ts, room.id, 'QA signed off on the composer changes.');
  await say(tm, room.id, 'Great, thanks both.');
  tm.close();

  // ── Mia's window, signed in before the camera rolls ────────────────────────────
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2 });
  await withCursor(ctx);
  const page = await ctx.newPage();
  await signIn(page, mia.email, false);
  await sidebar(page).getByRole('link', { name: `#${room.title}`, exact: true }).click();
  await page.getByText('Great, thanks both.').waitFor();
  await page.mouse.move(VIEW.width / 2, 520);
  await page.waitForTimeout(600);

  // ── Roll ───────────────────────────────────────────────────────────────────────
  const cdp = await ctx.newCDPSession(page);
  const frames: { t: number; file: string }[] = [];
  let t0 = 0;
  cdp.on('Page.screencastFrame', (f) => {
    const ts = f.metadata.timestamp ?? Date.now() / 1000;
    if (!t0) t0 = ts;
    const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(resolve(FRAMES, file), Buffer.from(f.data, 'base64'));
    frames.push({ t: ts - t0, file });
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: VIEW.width * 2, maxHeight: VIEW.height * 2 });
  const rollStart = Date.now() / 1000;
  const now = () => Date.now() / 1000 - rollStart;

  const cues: Cue[] = [{ t: 0, x: VIEW.width / 2, y: VIEW.height / 2, z: 1 }];
  const clicks: number[] = [];
  const captions: Caption[] = [];
  const caption = (text: string, sub?: string, dur = 2.6) => captions.push({ t: now(), end: now() + dur, text, sub });

  /** Point the camera at an element; zoom so it fills ~`fill` of the frame width. */
  const look = async (target: Locator, opts: { z?: number; fill?: number; dy?: number } = {}) => {
    const b = (await target.boundingBox())!;
    const z = opts.z ?? Math.max(1.4, Math.min(2.8, (VIEW.width * (opts.fill ?? 0.8)) / b.width));
    // Wider than the shot (message rows, the composer): frame its left edge, where the text starts.
    const vis = VIEW.width / z;
    const x = b.width > vis * 0.9 ? b.x + vis * 0.46 : b.x + b.width / 2;
    cues.push({ t: now(), x, y: b.y + b.height / 2 + (opts.dy ?? 0), z });
  };
  const wide = () => cues.push({ t: now(), x: VIEW.width / 2, y: VIEW.height / 2, z: 1 });
  const tap = async (target: Locator) => {
    const b = await target.boundingBox();
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 14 });
    clicks.push(now());
    await click(page, target);
  };
  const wait = (ms: number) => page.waitForTimeout(ms);
  const lastRow = () => page.locator('[data-index]').last();

  await wait(2400); // intro card over the wide shot

  // 1. Mia writes; the camera rides the composer, then follows the message into the log.
  const box = composer(page);
  await look(box, { z: 2.1 });
  await wait(500);
  await tap(box);
  await box.pressSequentially('Ship it Friday? 🚀', { delay: 55 });
  caption('Type. Enter. Live.');
  await wait(250);
  clicks.push(now());
  await box.press('Enter');
  await page.getByText('Ship it Friday?').waitFor();
  await wait(150);
  await look(lastRow(), { z: 2.2 });
  await wait(900);

  // 2. Jonas answers from somewhere else: it lands instantly.
  await say(tj, room.id, 'Staging is green. Ship it ✅');
  await page.getByText('Staging is green').waitFor();
  await wait(120);
  await look(lastRow(), { z: 2.2 });
  caption('Everyone sees it instantly', 'Socket.IO across every replica');
  await wait(1700);

  // 3. Reply with a quote and an image.
  const jrow = page.locator('[data-index]').filter({ hasText: 'Staging is green' }).last();
  await hover(page, jrow);
  await look(jrow.getByRole('button', { name: 'Reply' }), { z: 2.6 });
  await wait(450);
  await tap(jrow.getByRole('button', { name: 'Reply' }));
  await look(page.getByRole('form', { name: 'Message' }), { z: 1.9 });
  caption('Reply, attach, paste images');
  await box.pressSequentially('Burn-down attached', { delay: 50 });
  await page.getByLabel('Attach files').setInputFiles({ name: 'burn-down.png', mimeType: 'image/png', buffer: await chartPng(page) });
  await page.getByRole('list', { name: 'Attachments to send' }).waitFor();
  await wait(700);
  clicks.push(now());
  await box.press('Enter');
  await page.getByRole('img', { name: /burn-down/ }).last().waitFor().catch(() => undefined);
  await wait(300);
  await look(lastRow(), { z: 1.7 });
  await wait(1600);

  // 4. Unread counters: Sana posts in #ops.
  const opsChip = sidebar(page).getByRole('listitem').filter({ hasText: `#${ops.title}` });
  await look(sidebar(page).getByRole('list').first(), { z: 2.4, dy: 10 });
  await wait(500);
  await say(ts, ops.id, 'Deploy 412 is out');
  await wait(450);
  await say(ts, ops.id, 'Error rate back to baseline');
  await opsChip.getByText('2').waitFor().catch(() => undefined);
  caption('Unread at a glance');
  await wait(1700);

  // 5. Presence: Sana steps away → her ear tag half-fills (AFK).
  await look(details(page).getByRole('list', { name: 'Members' }), { z: 2.3 });
  caption('Presence on every ear tag', 'online · AFK · offline');
  await wait(600);
  ts.emit('presence:activity', 'idle');
  await details(page).getByRole('list', { name: 'Members' }).getByText('AFK').waitFor().catch(() => undefined);
  await wait(1900);

  // 6. Dark mode, then pull back.
  const toggle = page.getByRole('button', { name: 'Switch to dark theme' });
  await look(toggle, { z: 2.8 });
  await wait(550);
  await tap(toggle);
  await wait(350);
  wide();
  caption('Light & dark', undefined, 2);
  await wait(2200);
  await wait(2600); // outro card

  const duration = now();
  await cdp.send('Page.stopScreencast');
  [tj, ts].forEach((t) => t.close());
  await ctx.close();
  void ivo;
  console.log(`recorded ${frames.length} frames over ${duration.toFixed(1)} s`);

  // ── Render ───────────────────────────────────────────────────────────────────
  const timeline = { view: VIEW, out: OUT, duration, frames, cues, clicks, captions };
  writeFileSync(resolve(WORK, 'timeline.json'), JSON.stringify(timeline, null, 1));
  writeFileSync(resolve(WORK, 'director.html'), directorHtml());

  const dctx = await browser.newContext({ viewport: { width: OUT.width, height: OUT.height }, deviceScaleFactor: 1 });
  const d = await dctx.newPage();
  await d.goto(`file://${resolve(WORK, 'director.html')}`);
  await d.evaluate((tl) => (window as unknown as { setup: (t: unknown) => Promise<void> }).setup(tl), timeline);
  const total = Math.ceil(duration * OUT.fps);
  for (let i = 0; i < total; i++) {
    await d.evaluate((t) => (window as unknown as { draw: (t: number) => Promise<void> }).draw(t), i / OUT.fps);
    await d.screenshot({ path: resolve(RENDER, `o${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 94 });
  }
  await dctx.close();

  const ff = (args: string[]) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
  ff(['-framerate', String(OUT.fps), '-i', `${RENDER}/o%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-preset', 'slow', '-movflags', '+faststart', `${DOCS}/corral-reel.mp4`]);
  ff(['-i', `${DOCS}/corral-reel.mp4`, '-vf', 'fps=15,scale=360:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', `${DOCS}/corral-reel.gif`]);
  console.log(`wrote ${DOCS}/corral-reel.mp4 (${total} frames)`);
});

/** The compositor: draws one output frame for time t (seconds). */
function directorHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:BC;font-weight:700;src:url('file://${FONTS}/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2')}
@font-face{font-family:B;font-weight:500;src:url('file://${FONTS}/barlow/files/barlow-latin-500-normal.woff2')}
html,body{margin:0;width:${OUT.width}px;height:${OUT.height}px;overflow:hidden;background:#141a1a}
#bg{position:absolute;inset:0;background:radial-gradient(120% 70% at 50% 0%,#3a4645 0%,#26302f 45%,#141a1a 100%)}
#rail{position:absolute;left:0;right:0;top:0;height:14px;background:#f0c02f}
#app{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform;
  box-shadow:0 40px 90px -20px rgba(0,0,0,.65);border-radius:var(--r,0px)}
#shade{position:absolute;left:0;right:0;bottom:0;height:620px;background:linear-gradient(to top,rgba(13,18,18,.92),rgba(13,18,18,0));opacity:0}
.cap{position:absolute;left:72px;right:72px;bottom:190px;color:#fff;opacity:0}
.cap b{display:block;font:700 92px/0.98 BC;letter-spacing:.005em;text-transform:uppercase}
.cap b::after{content:'';display:block;width:120px;height:12px;margin-top:22px;background:#f0c02f;border-radius:2px 2px 6px 6px}
.cap span{display:block;margin-top:18px;font:500 40px/1.2 B;color:#e3eae7}
.card{position:absolute;inset:0;display:grid;place-content:center;text-align:center;opacity:0;background:rgba(20,26,26,.86)}
.card .w{font:700 210px/1 BC;letter-spacing:.06em;color:#f0c02f;text-transform:uppercase}
.card .s{margin-top:26px;font:500 46px/1.3 B;color:#e3eae7}
.card .tag{width:110px;height:132px;margin:0 auto 46px;border:7px solid #f0c02f;border-radius:28px 28px 48px 48px/28px 28px 56px 56px;
  background:linear-gradient(180deg,#f0c02f 50%,transparent 50%);position:relative}
.card .tag::before{content:'';position:absolute;top:14px;left:50%;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:#26302f}
</style></head><body>
<div id="bg"></div><div id="rail"></div>
<img id="app" src="src/f00000.jpg" alt="Corral app recording">
<div id="shade"></div>
<div class="cap" id="cap"><b></b><span></span></div>
<div class="card" id="intro"><div class="tag"></div><div class="w">Corral</div><div class="s">A classic web chat,<br>built for the herd.</div></div>
<div class="card" id="outro"><div class="tag"></div><div class="w">Corral</div><div class="s">Rooms · Friends · Files · Presence</div></div>
<script>
let TL, cam = [], W, H;
const ease = (x) => x < .5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3) / 2;
const back = (x) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3*Math.pow(x-1,3) + c1*Math.pow(x-1,2); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

window.setup = async (tl) => {
  TL = tl; W = tl.view.width; H = tl.view.height;
  await document.fonts.load('700 40px BC'); await document.fonts.load('500 20px B');
  // Pre-simulate the camera at frame resolution: each cue starts an eased move from wherever the camera is.
  const n = Math.ceil(tl.duration * tl.out.fps) + 1, MOVE = 0.75;
  let cur = { x: tl.cues[0].x, y: tl.cues[0].y, z: tl.cues[0].z }, from = cur, to = cur, start = -1, ci = 1;
  for (let i = 0; i < n; i++) {
    const t = i / tl.out.fps;
    while (ci < tl.cues.length && tl.cues[ci].t <= t) { from = { ...cur }; to = tl.cues[ci]; start = tl.cues[ci].t; ci++; }
    if (start >= 0) {
      const k = ease(clamp((t - start) / MOVE, 0, 1));
      cur = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z + (to.z - from.z) * k };
    }
    cam.push({ ...cur });
  }
};

let shown = '';
window.draw = async (t) => {
  const O = TL.out, i = Math.min(cam.length - 1, Math.round(t * O.fps));
  let { x, y, z } = cam[i];
  // Click punch-in: a quick 7% bump that settles.
  for (const c of TL.clicks) { const d = t - c; if (d >= 0 && d < .45) z *= 1 + .07 * Math.sin(Math.PI * d / .45); }
  // Source frame: the newest one at or before t.
  let f = TL.frames[0];
  for (const fr of TL.frames) { if (fr.t <= t) f = fr; else break; }
  const img = document.getElementById('app');
  if (f.file !== shown) { img.src = 'src/' + f.file; await img.decode(); shown = f.file; }
  const base = O.width / W, s = base * z;
  img.style.width = W + 'px'; img.style.height = H + 'px';
  // Zoomed in, the subject sits ~40% down the frame, clear of the caption zone at the bottom;
  // the app may float on the dark ground above/below, but never shows past its side edges.
  const anchor = 0.5 - 0.1 * clamp((z - 1) / 0.4, 0, 1);
  let tx = O.width / 2 - x * s, ty = O.height * anchor - y * s;
  tx = clamp(tx, O.width - W * s, 0);
  // Zoomed in, the app covers the frame from the top down to the caption zone: no empty ground.
  const floor = O.height - 520;
  if (H * s >= floor) ty = clamp(ty, floor - H * s, 0);
  const r = clamp((1.25 - z) / .25, 0, 1) * 18; // rounded corners only in the wide shot
  img.style.setProperty('--r', (r / s) + 'px');
  img.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')';

  // Captions: slide up + fade in, fade out.
  const cap = TL.captions.filter((c) => t >= c.t && t < c.end + .35).pop();
  const el = document.getElementById('cap'), shade = document.getElementById('shade');
  if (cap) {
    const a = clamp((t - cap.t) / .35, 0, 1), o = clamp((cap.end + .35 - t) / .35, 0, 1);
    el.querySelector('b').textContent = cap.text; el.querySelector('span').textContent = cap.sub || '';
    el.style.opacity = Math.min(a, o); el.style.transform = 'translateY(' + (1 - back(a)) * 60 + 'px)';
    shade.style.opacity = Math.min(a, o);
  } else { el.style.opacity = 0; shade.style.opacity = 0; }

  // Intro (first 2.2 s) and outro (last 2.4 s) cards.
  const card = (id, a) => { const c = document.getElementById(id); c.style.opacity = a;
    c.firstElementChild.style.transform = 'translateY(' + (1 - back(clamp(a * 1.2, 0, 1))) * -40 + 'px)'; };
  card('intro', t < 1.7 ? 1 : clamp((2.2 - t) / .5, 0, 1));
  card('outro', clamp((t - (TL.duration - 2.4)) / .5, 0, 1));
};
</script></body></html>`;
}
