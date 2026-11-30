import { expect, test } from '../support/fixtures';
import { registerUsers } from '../support/api';
import { demo, uniq } from '../support/env';
import type { Locator } from '@playwright/test';
import { composer, detailsPanel, distanceFromBottom, openChat, send, sidebar, topMenu } from '../support/ui';

/** Two people in two browsers (2.5). */

test('history opens at the newest message; a sent message reaches the other browser live', async ({ signIn }) => {
  const alice = await signIn(demo('alice').email, demo('alice').password);
  const bob = await signIn(demo('bob').email, demo('bob').password);
  await openChat(alice, '#general');
  await openChat(bob, '#general');
  await expect(alice.locator('[data-index]').first()).toBeVisible();
  await expect.poll(() => distanceFromBottom(alice)).toBeLessThan(5);

  const text = `live ${uniq()}`;
  await send(alice, text);
  await expect(alice.getByText(text)).toBeVisible();
  await expect(composer(alice)).toHaveValue('');
  await expect(bob.getByText(text)).toBeVisible();
  await expect(alice.getByText('sending…')).toHaveCount(0);

  // Both lists stick to the bottom (regression: margins in the list header left them 32 px short).
  await expect.poll(() => distanceFromBottom(alice)).toBeLessThan(5);
  await expect.poll(() => distanceFromBottom(bob)).toBeLessThan(5);
});

test('reply quotes the original message', async ({ signIn }) => {
  const alice = await signIn(demo('alice').email, demo('alice').password);
  const bob = await signIn(demo('bob').email, demo('bob').password);
  await openChat(alice, '#general');
  await openChat(bob, '#general');

  const question = `question ${uniq()}`;
  await send(alice, question);
  const row = bob.locator('[data-index]').filter({ hasText: question });
  await row.getByRole('button', { name: 'Reply' }).click();
  await expect(bob.getByText(`Replying to alice: ${question}`)).toBeVisible();
  const answer = `answer ${uniq()}`;
  await send(bob, answer);

  const replyRow = alice.locator('[data-index]').filter({ hasText: answer });
  await expect(replyRow.locator('blockquote')).toHaveText(`alice: ${question}`);
});

test('Shift+Enter adds a line; over-long text cannot be sent', async ({ signIn }) => {
  const alice = await signIn(demo('alice').email, demo('alice').password);
  await openChat(alice, '#general');
  await composer(alice).fill('line one');
  await composer(alice).press('Shift+Enter');
  await composer(alice).pressSequentially('line two');
  await expect(composer(alice)).toHaveValue('line one\nline two');

  await composer(alice).fill('x'.repeat(3073));
  await expect(alice.getByRole('button', { name: 'Send' })).toBeDisabled();
  await expect(alice.getByText('Too long: 3073 / 3072 bytes')).toBeVisible();
});

test('unread badge counts messages in chats that are not open and clears when opened', async ({ signIn }) => {
  const alice = await signIn(demo('alice').email, demo('alice').password);
  const bob = await signIn(demo('bob').email, demo('bob').password);
  await openChat(alice, '#general');
  await openChat(bob, '#general');
  await openChat(bob, '#engineering');

  await send(alice, `ping ${uniq()}`);
  await send(alice, `ping ${uniq()}`);
  const generalItem = sidebar(bob).getByRole('listitem').filter({ hasText: '#general' }).first();
  await expect(generalItem).toContainText('2 unread');

  await openChat(bob, '#general');
  await expect(generalItem).not.toContainText('unread');
  await bob.reload();
  await expect(sidebar(bob).getByRole('listitem').filter({ hasText: '#general' }).first()).not.toContainText('unread');
});

test('a newcomer finds #general in the catalog and joins it', async ({ signIn, page }) => {
  const id = uniq();
  await page.goto('/register');
  await page.getByLabel('Email').fill(`join-${id}@example.com`);
  await page.getByLabel('Username').fill(`join_${id}`);
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByLabel('Repeat password').fill('password123');
  await page.getByRole('button', { name: 'Register' }).click();

  await topMenu(page).getByRole('link', { name: 'Public rooms' }).click();
  await page.getByPlaceholder('Search rooms').fill('gen');
  await expect(page.getByText('#engineering')).toHaveCount(0);
  await page.getByRole('row').filter({ has: page.getByText('#general', { exact: true }) }).getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('heading', { level: 2, name: '#general' })).toBeVisible();

  const alice = await signIn(demo('alice').email, demo('alice').password);
  await openChat(alice, '#general');
  const hello = `welcome join_${id}`;
  await send(alice, hello);
  await expect(page.getByText(hello)).toBeVisible();
});

test('emoji picker inserts at the caret; emoji-only messages are shown large', async ({ signIn }) => {
  const [a] = await registerUsers('uie', 1);
  const room = await a.json<{ title: string }>(a.post('/rooms', { name: `emoji-${uniq()}`, visibility: 'public' }));
  const page = await signIn(a.me!.email, 'password123');
  await openChat(page, `#${room.title}`);

  await composer(page).fill('ship it');
  await composer(page).press('Home');
  const trigger = page.getByRole('button', { name: 'Insert emoji' });
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Emoji' });
  await picker.getByRole('searchbox', { name: 'Search emoji' }).fill('rocket');
  await picker.getByRole('button', { name: 'rocket' }).click();
  await expect(picker).toHaveCount(0);
  await expect(composer(page)).toHaveValue('🚀ship it');
  await expect(composer(page)).toBeFocused();

  // Escape closes and returns focus to the button; the pick shows up under Recent.
  await trigger.click();
  await expect(picker.getByRole('region', { name: 'Recent' }).getByRole('button', { name: 'rocket' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await send(page, '🎉');
  const big = page.locator('[data-index]').filter({ hasText: '🎉' }).last().getByText('🎉', { exact: true });
  await expect(big).toHaveCSS('font-size', '34px');
});

test('a message sent before the history has loaded stays in the list (slow history response)', async ({ signIn }) => {
  const [a] = await registerUsers('uis', 1);
  const room = await a.json<{ id: string; title: string }>(a.post('/rooms', { name: `slow-${uniq()}`, visibility: 'public' }));
  const page = await signIn(a.me!.email, 'password123');
  // The server reads the history at once (before the message exists), but the answer reaches
  // the browser late, after the send has been acknowledged: as on a busy network.
  await page.route(new RegExp(`/api/chats/${room.id}/messages\\?limit=`), async (route) => {
    const response = await route.fetch();
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ response });
  });
  await sidebar(page).getByRole('link', { name: `#${room.title}`, exact: true }).click();
  const text = `early ${uniq()}`;
  await send(page, text);
  await page.waitForTimeout(2000); // the page has arrived by now
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.locator('[data-index]')).toHaveCount(1);
});

test('own message shows once when it arrives live before the send is acknowledged (slow ack)', async ({ signIn }) => {
  const [a] = await registerUsers('uia', 1);
  const room = await a.json<{ id: string; title: string }>(a.post('/rooms', { name: `ack-${uniq()}`, visibility: 'public' }));
  const page = await signIn(a.me!.email, 'password123');
  // Hold back Socket.IO acks ("43<id>[…]") from the server, so message:new always wins the race.
  await page.context().routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => (typeof m === 'string' && m.startsWith('43') ? setTimeout(() => ws.send(m), 1500) : ws.send(m)));
  });
  await page.reload(); // reconnect the socket through the route
  await sidebar(page).getByRole('link', { name: `#${room.title}`, exact: true }).click();
  await expect(composer(page)).toBeEditable();

  const text = `once ${uniq()}`;
  await send(page, text);
  const rows = page.locator('[data-index]').filter({ hasText: text });
  // The live copy has arrived (no "sending…" left) while the ack is still held back…
  await expect(rows.filter({ hasNotText: 'sending…' })).toHaveCount(1);
  expect(await rows.count()).toBe(1); // …and it replaced the optimistic row instead of adding one.
  await page.waitForTimeout(1700); // the ack arrives
  await expect(rows).toHaveCount(1);
  await expect(page.getByText('sending…')).toHaveCount(0);
});

test('layout: rooms and contacts on the left (collapsible, remembered), chat in the centre, details on the right', async ({ signIn }) => {
  const page = await signIn(demo('carol').email, demo('carol').password);
  await openChat(page, '#general');
  const toggle = page.getByRole('button', { name: 'Rooms & contacts' });

  // Wireframe order (spec 4.1): rooms + contacts | chat | room info + members.
  const x = async (l: Locator) => (await l.boundingBox())!.x;
  const chat = page.getByRole('heading', { level: 2, name: '#general' });
  expect(await x(sidebar(page))).toBeLessThan(await x(chat));
  expect(await x(chat)).toBeLessThan(await x(detailsPanel(page)));

  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar(page)).toBeHidden();
  await expect(detailsPanel(page)).toBeVisible(); // only the left column collapses

  await page.reload();
  await expect(chat).toBeVisible();
  await expect(sidebar(page)).toBeHidden();

  // Narrow screens ignore the desktop collapse: one drawer with rooms, contacts and details.
  await page.setViewportSize({ width: 700, height: 800 });
  // Wait for the narrow layout (details move into the drawer) before using the toggle:
  // clicked while the page is still in desktop mode, it would expand the desktop column.
  await expect(detailsPanel(page)).toBeHidden();
  await toggle.click();
  await expect(sidebar(page)).toBeVisible();
  await expect(detailsPanel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sidebar(page)).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(detailsPanel(page)).toBeVisible(); // desktop layout again
  await toggle.click();
  await expect(sidebar(page)).toBeVisible();
});
