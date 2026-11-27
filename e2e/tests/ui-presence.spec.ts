import { expect, test } from '../support/fixtures';
import { LIMITS } from '@corral/shared';
import { registerUsers } from '../support/api';
import { uniq } from '../support/env';
import { contactPresence, memberPresence, openChat, send, sidebar } from '../support/ui';

/**
 * Two fresh friends ("alice" and "bob") sharing two fresh public rooms. Presence tests use
 * their own users: a demo account someone is signed in to elsewhere would never be offline.
 */
async function friendsWithRooms(prefix: string) {
  const [alice, bob] = await registerUsers(prefix, 2);
  await bob.post('/contacts/requests', { userId: alice.me!.id });
  const reqs = await alice.json<{ incoming: { id: string }[] }>(alice.get('/contacts/requests'));
  await alice.post(`/contacts/requests/${reqs.incoming[0].id}/accept`);
  const rooms: string[] = [];
  for (const name of ['lobby', 'backroom']) {
    const room = await alice.json<{ id: string; title: string }>(alice.post('/rooms', { name: `${name}-${uniq()}`, visibility: 'public' }));
    await bob.post(`/rooms/${room.id}/join`);
    rooms.push(`#${room.title}`);
  }
  return { alice: alice.me!, bob: bob.me!, lobby: rooms[0], backroom: rooms[1] };
}

/**
 * Presence across tabs (2.2), one of the tricky rules: a user is online while any tab is
 * active, AFK only when every tab has been idle for a minute, offline when all tabs close.
 * Uses real time (the idle timer is 60 s), so this test is slow on purpose.
 */
test('multi-tab presence as seen by another user', { tag: '@slow' }, async ({ signIn }) => {
  // Two idle periods of AFK_AFTER_MS each, plus sign-ins and assertions.
  test.setTimeout(2 * LIMITS.AFK_AFTER_MS + 60_000);

  const who = await friendsWithRooms('upm');
  const bob = await signIn(who.bob.email, 'password123');
  await openChat(bob, who.lobby);

  const aliceTab1 = await signIn(who.alice.email, 'password123');
  await openChat(aliceTab1, who.lobby);
  const aliceTab2 = await aliceTab1.context().newPage(); // same browser, second tab
  await aliceTab2.goto('/');
  await expect(aliceTab2.getByRole('heading', { level: 2 })).toBeVisible();
  await expect(memberPresence(bob, who.alice.username)).toHaveAttribute('aria-label', 'online');

  // Tab 2 keeps getting input for a while longer than tab 1: still online while one tab is active.
  const keepBusy = setInterval(() => void aliceTab2.mouse.move(Math.random() * 400, Math.random() * 400).catch(() => undefined), 5_000);
  await bob.waitForTimeout(LIMITS.AFK_AFTER_MS + 3_000);
  await expect(memberPresence(bob, who.alice.username)).toHaveAttribute('aria-label', 'online');

  // Now tab 2 stops too: both idle → AFK (pushed within 2 s of the last tab going idle).
  // Meanwhile bob keeps posting into the room alice has open: incoming messages scroll her
  // list, which must not count as her activity (regression).
  clearInterval(keepBusy);
  let n = 0;
  const chatter = setInterval(() => void send(bob, `are you there? ${++n}`).catch(() => undefined), 10_000);
  await expect(memberPresence(bob, who.alice.username)).toHaveAttribute('aria-label', 'afk', { timeout: LIMITS.AFK_AFTER_MS + 5_000 });

  clearInterval(chatter);

  // Any input in any tab → online again.
  await aliceTab1.mouse.move(10, 10);
  await expect(memberPresence(bob, who.alice.username)).toHaveAttribute('aria-label', 'online', { timeout: 2_000 });

  // Closing every tab → offline.
  await aliceTab1.context().close();
  await expect(memberPresence(bob, who.alice.username)).toHaveAttribute('aria-label', 'offline', { timeout: 2_000 });
});

test('live presence is not overwritten by the chat list snapshot when unread counts change', async ({ signIn }) => {
  // bob loads the app while alice is offline: his chat list carries "alice offline".
  const who = await friendsWithRooms('upl');
  const bob = await signIn(who.bob.email, 'password123');
  await openChat(bob, who.backroom);
  const aliceBadge = contactPresence(bob, who.alice.username);
  await expect(aliceBadge).toHaveAttribute('aria-label', 'offline');

  const alice = await signIn(who.alice.email, 'password123');
  await expect(aliceBadge).toHaveAttribute('aria-label', 'online', { timeout: 2_000 });

  // A message in a chat bob does not have open changes his unread counters (chat list state)...
  await openChat(alice, who.lobby);
  await send(alice, 'unread bump');
  await expect(sidebar(bob).getByRole('listitem').filter({ hasText: who.lobby }).first()).toContainText('unread');
  // ...which must not resurrect the stale "offline" (regression).
  await expect(aliceBadge).toHaveAttribute('aria-label', 'online');
  await bob.waitForTimeout(500);
  await expect(aliceBadge).toHaveAttribute('aria-label', 'online');
});
