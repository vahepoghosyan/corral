import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, type Browser, type Page } from '@playwright/test';
import type { AttachmentDto, ChatSummaryDto, FriendRequestsDto, MessageDto } from '@corral/shared';
import type { Tab } from '../support/api';
import { cast, chartPng, details, sidebar, signIn, topMenu, type Person } from './stage';

/**
 * Product screenshots in light and dark, desktop and phone → docs/screenshots/.
 * `npm run screenshots`. Stages its own cast and rooms; never wipes data.
 */

const OUT = resolve(__dirname, '../../docs/screenshots');
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function online(p: Person, activity: 'active' | 'idle'): Promise<Tab> {
  const tab = await p.api.tab();
  tab.emit('presence:activity', activity);
  return tab;
}

async function say(tab: Tab, chatId: string, body: string, extra: object = {}): Promise<MessageDto> {
  const res = await tab.ask<{ ok: true; data: MessageDto } | { ok: false; error: string }>('message:send', { chatId, body, clientId: crypto.randomUUID(), ...extra });
  if (!res.ok) throw new Error(`send failed: ${res.error}`);
  return res.data;
}

async function page(browser: Browser, who: Person, theme: 'light' | 'dark', viewport = DESKTOP): Promise<Page> {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => localStorage.setItem('corral-theme', t), theme);
  const p = await ctx.newPage();
  await signIn(p, who.email, false);
  return p;
}

const shot = async (p: Page, name: string) => {
  await p.mouse.move(p.viewportSize()!.width / 2, 120); // the header: no hover states
  await p.waitForTimeout(500);
  await p.screenshot({ path: resolve(OUT, `${name}.png`) });
};

test('product screenshots', async ({ browser }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  const { nora, theo, ivy, omar } = await cast(['nora', 'theo', 'ivy', 'omar'] as const);
  const sfx = nora.me.username.slice(4);

  // Rooms: #design-review (the one on screen) and #ops (unread).
  const room = await nora.api.json<ChatSummaryDto>(nora.api.post('/rooms', { name: `design-review${sfx}`, description: 'Weekly critique of what ships next', visibility: 'public' }));
  const ops = await omar.api.json<ChatSummaryDto>(omar.api.post('/rooms', { name: `ops${sfx}`, description: 'Deploys and incidents', visibility: 'public' }));
  for (const p of [theo, ivy, omar]) await p.api.json(p.api.post(`/rooms/${room.id}/join`));
  await nora.api.json(nora.api.post(`/rooms/${ops.id}/join`));
  await nora.api.json(nora.api.put(`/rooms/${room.id}/admins/${theo.me.id}`));

  // nora ↔ theo are friends; omar's request waits.
  await theo.api.json(theo.api.post('/contacts/requests', { userId: nora.me.id }));
  const reqs = await nora.api.json<FriendRequestsDto>(nora.api.get('/contacts/requests'));
  await nora.api.json(nora.api.post(`/contacts/requests/${reqs.incoming[0].id}/accept`));
  await omar.api.json(omar.api.post('/contacts/requests', { userId: nora.me.id, message: 'Saw your talk on rails, let’s connect' }));

  // Conversation.
  const [tn, tt, ti, to] = [await online(nora, 'active'), await online(theo, 'active'), await online(ivy, 'idle'), await online(omar, 'active')];
  await say(tn, room.id, 'Morning! Today: the new composer and the members panel.');
  await say(tt, room.id, 'I pushed the attachment previews last night.');
  await say(tt, room.id, 'Images render inline now, files get a card.');
  const q = await say(ti, room.id, 'Do we keep the hover toolbar on touch devices?');
  await say(tn, room.id, 'Yes, always visible when there is no hover.', { replyToId: q.id });
  const att = await theo.api.json<AttachmentDto>(theo.api.upload(room.id, 'burn-down.png', await chartPng(await (await browser.newContext()).newPage()), 'image/png'));
  await say(tt, room.id, 'Burn-down for the release:', { attachments: [{ id: att.id }] });
  const edited = await say(ti, room.id, 'Looks good to me. Shipping Thursday.');
  await ti.ask('message:edit', { messageId: edited.id, body: 'Looks good to me. Shipping Friday.' });
  for (const line of ['Deploy 412 is out.', 'Error rate back to baseline.', 'Postmortem doc is up.']) await say(to, ops.id, line);
  const dm = await theo.api.json<{ chatId: string }>(theo.api.post(`/contacts/${nora.me.id}/chat`));
  await say(tt, dm.chatId, 'Got a minute after standup?');
  to.close(); // omar goes offline

  // Desktop, light and dark.
  for (const theme of ['light', 'dark'] as const) {
    const p = await page(browser, nora, theme);
    await sidebar(p).getByRole('link', { name: `#design-review${sfx}`, exact: true }).click();
    await p.getByText('Shipping Friday').waitFor();
    tt.emit('presence:activity', 'active');
    await shot(p, `chat-${theme}`);
    if (theme === 'light') {
      await details(p).getByRole('button', { name: 'Manage room' }).click();
      await shot(p, 'manage-room');
      await p.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      await topMenu(p).getByRole('link', { name: 'Public rooms' }).click();
      await shot(p, 'public-rooms');
      await topMenu(p).getByRole('link', { name: /Contacts/ }).click();
      await shot(p, 'contacts');
      await topMenu(p).getByRole('link', { name: 'Sessions' }).click();
      await shot(p, 'sessions');
      await topMenu(p).getByRole('button', { name: 'Sign out' }).click();
      await p.getByRole('button', { name: 'Sign in' }).waitFor();
      await shot(p, 'sign-in');
    }
    await p.context().close();
  }

  // Phone.
  const ph = await page(browser, nora, 'light', PHONE);
  await ph.goto(`/?chat=${room.id}`);
  await ph.getByText('Shipping Friday').waitFor();
  await shot(ph, 'phone-chat');
  await ph.getByRole('button', { name: 'Rooms & people' }).click();
  await shot(ph, 'phone-drawer');
  await ph.keyboard.press('Escape');
  await ph.getByRole('button', { name: 'Menu' }).click();
  await shot(ph, 'phone-menu');
  await ph.context().close();

  [tn, tt, ti].forEach((t) => t.close());
});
