import { expect, test } from '@playwright/test';
import { LIMITS, type ChatMemberDto, type ChatSummaryDto, type HistoryPage, type MessageDto, type PresenceUpdate, type RoomCatalogItemDto } from '@corral/shared';
import { ApiClient, registerUsers, type RecordedEvent, type Tab } from '../support/api';
import { demo, uniq } from '../support/env';

/** Rooms, permissions, the message pipeline, unread counters and presence over HTTP + sockets (2.2, 2.4, 2.5). */

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

let alice: ApiClient, bob: ApiClient, newcomer: ApiClient;
let general: ChatSummaryDto, coreTeam: ChatSummaryDto, direct: ChatSummaryDto;

test.beforeAll(async () => {
  alice = await ApiClient.signedIn(demo('alice').email, demo('alice').password);
  bob = await ApiClient.signedIn(demo('bob').email, demo('bob').password);
  const id = uniq();
  newcomer = await ApiClient.create('newcomer');
  newcomer.me = await newcomer.json(newcomer.post('/auth/register', { email: `n-${id}@example.com`, username: `n_${id}`, password: 'password123' }));

  const chats = await alice.json<ChatSummaryDto[]>(alice.get('/chats'));
  general = chats.find((c) => c.title === 'general')!;
  coreTeam = chats.find((c) => c.title === 'core-team')!;
  direct = chats.find((c) => c.type === 'direct')!;
});

const isPresence = (userId: string, status: string) => (e: RecordedEvent) =>
  e.event === 'presence:update' && (e.args[0] as PresenceUpdate[]).some((u) => u.userId === userId && u.status === status);

test('chat list shows rooms and the direct dialog with its peer', async () => {
  expect(general && coreTeam).toBeTruthy();
  expect(direct.title).toBe('bob');
  expect(direct.peer?.id).toBe(bob.me!.id);
});

test('catalog lists public rooms only and supports search', async () => {
  const found = await newcomer.json<RoomCatalogItemDto[]>(newcomer.get('/rooms?q=gen'));
  // Other rooms may exist on a shared stack: every hit must match, and #general must be among them.
  expect(found.every((r) => `${r.name} ${r.description}`.toLowerCase().includes('gen'))).toBe(true);
  expect(found.find((r) => r.name === 'general')?.memberCount).toBeGreaterThanOrEqual(4);
  expect(found.map((r) => r.name)).not.toContain('engineering');
  const all = await newcomer.json<RoomCatalogItemDto[]>(newcomer.get('/rooms'));
  expect(all.map((r) => r.name)).not.toContain('core-team');
});

test('non-members: private rooms are invisible, public rooms need joining first', async () => {
  expect((await newcomer.get(`/chats/${coreTeam.id}/messages`)).status()).toBe(404);
  expect((await newcomer.post(`/rooms/${coreTeam.id}/join`)).status()).toBe(404);
  expect((await newcomer.get(`/chats/${direct.id}/members`)).status()).toBe(404);
  expect((await newcomer.get(`/chats/${general.id}/messages`)).status()).toBe(403);

  const tab = await newcomer.tab();
  const ack = await tab.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'x', body: 'hi' });
  expect(ack).toEqual({ ok: false, error: 'Join the room first' });
  tab.close();
});

test('joining a public room moves live tabs into it', async () => {
  const tab = await newcomer.tab();
  expect((await newcomer.post(`/rooms/${general.id}/join`)).status()).toBe(204);
  expect(await tab.waitFor((e) => e.event === 'chat:membership' && (e.args[0] as { chatId: string }).chatId === general.id)).toBeTruthy();

  const ack = await tab.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'j1', body: 'joined!' });
  expect(ack.ok).toBe(true);
  expect(await tab.waitFor((e) => e.event === 'message:new' && (e.args[0] as MessageDto).body === 'joined!')).toBeTruthy();
  tab.close();
});

test.describe('message pipeline', () => {
  let tabs: Tab[];
  test.beforeEach(async () => {
    tabs = [await alice.tab(), await alice.tab(), await bob.tab()];
  });
  test.afterEach(() => tabs.forEach((t) => t.close()));

  test('validates text: not blank, at most 3 KB of UTF-8', async () => {
    const [a] = tabs;
    const tooLong = await a.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'l', body: 'é'.repeat(LIMITS.MESSAGE_MAX_BYTES / 2 + 1) });
    expect(tooLong.ok).toBe(false);
    const blank = await a.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'b', body: '  \n ' });
    expect(blank.ok).toBe(false);
  });

  test('persisted message is acked to the sender and delivered once to every tab', async () => {
    const [a1, a2, b] = tabs;
    const body = `hello ${uniq()} ✓`;
    const ack = await a1.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'c1', body });
    expect(ack.ok).toBe(true);
    const msg = (ack as { data: MessageDto }).data;
    expect(msg).toMatchObject({ chatId: general.id, body, author: { id: alice.me!.id } });

    for (const t of [a1, a2, b]) expect(await t.waitFor((e) => e.event === 'message:new' && (e.args[0] as MessageDto).id === msg.id)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 200));
    expect(a2.events.filter((e) => e.event === 'message:new' && (e.args[0] as MessageDto).id === msg.id)).toHaveLength(1);
  });

  test('replies quote a message from the same chat only', async () => {
    const [a, , b] = tabs;
    const first = (await a.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'r0', body: 'question?' })) as { data: MessageDto };
    const reply = await b.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'r1', body: 'answer', replyToId: first.data.id });
    expect(reply.ok && reply.data.replyTo).toMatchObject({ id: first.data.id, author: { id: alice.me!.id }, body: 'question?' });

    const elsewhere = (await alice.json<HistoryPage>(alice.get(`/chats/${direct.id}/messages?limit=1`))).items[0];
    const cross = await b.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'r2', body: 'x', replyToId: elsewhere.id });
    expect(cross.ok).toBe(false);
  });
});

test('unread counters: grow for other members, reset by chat:read on every tab of the reader', async () => {
  const carol = await ApiClient.signedIn(demo('carol').email, demo('carol').password);
  const tab = await alice.tab();
  const before = (await carol.json<ChatSummaryDto[]>(carol.get('/chats'))).find((c) => c.id === general.id)!.unreadCount;
  const sent = (await tab.ask<Ack<MessageDto>>('message:send', { chatId: general.id, clientId: 'u', body: 'unread?' })) as { data: MessageDto };
  const after = (await carol.json<ChatSummaryDto[]>(carol.get('/chats'))).find((c) => c.id === general.id)!.unreadCount;
  expect(after).toBe(before + 1);
  expect((await alice.json<ChatSummaryDto[]>(alice.get('/chats'))).find((c) => c.id === general.id)!.unreadCount).toBe(0);

  const [c1, c2] = [await carol.tab(), await carol.tab()];
  c1.emit('chat:read', { chatId: general.id, lastReadMessageId: sent.data.id });
  for (const t of [c1, c2]) {
    const e = await t.waitFor((ev) => ev.event === 'unread:update');
    expect(e?.args[0]).toEqual({ chatId: general.id, unreadCount: 0 });
  }
  expect((await carol.json<ChatSummaryDto[]>(carol.get('/chats'))).find((c) => c.id === general.id)!.unreadCount).toBe(0);
  [tab, c1, c2].forEach((t) => t.close());
});

test('history is keyset-paginated, oldest → newest within a page', async () => {
  const p1 = await alice.json<HistoryPage>(alice.get(`/chats/${general.id}/messages?limit=3`));
  expect(p1.items).toHaveLength(3);
  expect(p1.items[0].id).toBeLessThan(p1.items[2].id);
  expect(p1.nextBefore).toBe(p1.items[0].id);

  const p2 = await alice.json<HistoryPage>(alice.get(`/chats/${general.id}/messages?limit=3&before=${p1.nextBefore}`));
  expect(p2.items.every((m) => m.id < p1.nextBefore!)).toBe(true);

  const all = await alice.json<HistoryPage>(alice.get(`/chats/${general.id}/messages?limit=100&before=6`));
  expect(all.nextBefore).toBeNull();
  expect((await alice.get(`/chats/${general.id}/messages?limit=1000`)).status()).toBe(400);
});

test('presence: any active tab → online, all idle → afk, no tabs → offline; pushed to viewers within 2 s', async () => {
  // Own users: a demo account someone is signed in to elsewhere would never go offline here.
  const [pa, pb, pc] = await registerUsers('prs', 3);
  await pb.post('/contacts/requests', { userId: pa.me!.id });
  const reqs = await pa.json<{ incoming: { id: string }[] }>(pa.get('/contacts/requests'));
  await pa.post(`/contacts/requests/${reqs.incoming[0].id}/accept`);
  const room = await pa.json<ChatSummaryDto>(pa.post('/rooms', { name: `presence-${uniq()}`, visibility: 'public' }));
  await pb.post(`/rooms/${room.id}/join`);
  await pc.post(`/rooms/${room.id}/join`);

  const [a1, a2] = [await pa.tab(), await pa.tab()];
  const viewer = await pb.tab();
  expect((await viewer.ask<Ack<null>>('chat:open', { chatId: room.id })).ok).toBe(true);
  const members = await pb.json<ChatMemberDto[]>(pb.get(`/chats/${room.id}/members`));
  expect(members.find((m) => m.user.id === pa.me!.id)?.presence).toBe('online');

  viewer.clear();
  a1.emit('presence:activity', 'idle');
  await new Promise((r) => setTimeout(r, 1200));
  expect(viewer.events.some(isPresence(pa.me!.id, 'afk'))).toBe(false);

  a2.emit('presence:activity', 'idle');
  expect(await viewer.waitFor(isPresence(pa.me!.id, 'afk'), 2000)).toBeTruthy();
  a1.emit('presence:activity', 'active');
  expect(await viewer.waitFor(isPresence(pa.me!.id, 'online'), 2000)).toBeTruthy();

  // A tab that closed the room stops receiving member presence.
  viewer.emit('chat:close', { chatId: room.id });
  await new Promise((r) => setTimeout(r, LIMITS.PRESENCE_BATCH_MS * 3));
  viewer.clear();
  const pcTab = await pc.tab();
  await new Promise((r) => setTimeout(r, LIMITS.PRESENCE_BATCH_MS * 3));
  pcTab.close();
  await new Promise((r) => setTimeout(r, LIMITS.PRESENCE_BATCH_MS * 3));
  expect(viewer.events.some((e) => e.event === 'presence:update' && (e.args[0] as PresenceUpdate[]).some((u) => u.userId === pc.me!.id))).toBe(false);

  // pb is pa's friend, so he still gets her updates without the room open.
  viewer.clear();
  a1.close();
  a2.close();
  expect(await viewer.waitFor(isPresence(pa.me!.id, 'offline'), 2000)).toBeTruthy();
  viewer.close();
});
