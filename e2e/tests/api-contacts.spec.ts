import { expect, test } from '@playwright/test';
import type { ChatSummaryDto, ContactDto, FriendRequestsDto, HistoryPage, MessageDto, UserDto } from '@corral/shared';
import { ApiClient, registerUsers } from '../support/api';
import { uniq } from '../support/env';
import { resetRateLimits } from '../support/limits';

/** Contacts, personal dialogs and user-to-user bans (2.3, 2.5.1). */

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

test.beforeAll(() => resetRateLimits());

async function befriend(a: ApiClient, b: ApiClient) {
  await a.json(a.post('/contacts/requests', { username: b.me!.username }));
  const req = (await b.json<FriendRequestsDto>(b.get('/contacts/requests'))).incoming.find((r) => r.from.id === a.me!.id)!;
  expect((await b.post(`/contacts/requests/${req.id}/accept`)).status()).toBe(204);
}

async function trySend(c: ApiClient, chatId: string, body: string): Promise<Ack<MessageDto>> {
  const tab = await c.tab();
  const ack = await tab.ask<Ack<MessageDto>>('message:send', { chatId, clientId: uniq(), body });
  tab.close();
  return ack;
}

const dialogWith = async (c: ApiClient, chatId: string) => (await c.json<ChatSummaryDto[]>(c.get('/chats'))).find((x) => x.id === chatId);

test('friend request with a message needs the recipient\'s confirmation', async () => {
  const [a, b] = await registerUsers('fr', 2);
  const bTab = await b.tab();
  expect(await a.json(a.post('/contacts/requests', { username: b.me!.username, message: 'hi, it is me' }))).toEqual({ status: 'sent' });
  expect(await bTab.waitFor((e) => e.event === 'contacts:changed')).toBeTruthy();

  const { incoming } = await b.json<FriendRequestsDto>(b.get('/contacts/requests'));
  expect(incoming).toEqual([expect.objectContaining({ from: a.me && { id: a.me.id, username: a.me.username }, message: 'hi, it is me' })]);
  expect((await a.json<FriendRequestsDto>(a.get('/contacts/requests'))).outgoing).toHaveLength(1);
  expect(await a.json<ContactDto[]>(a.get('/contacts'))).toEqual([]);
  expect((await a.post('/contacts/requests', { username: b.me!.username })).status()).toBe(409);

  expect((await a.post(`/contacts/requests/${incoming[0].id}/accept`)).status()).toBe(404); // only the recipient accepts
  expect((await b.post(`/contacts/requests/${incoming[0].id}/accept`)).status()).toBe(204);
  const contacts = await a.json<ContactDto[]>(a.get('/contacts'));
  expect(contacts).toEqual([expect.objectContaining({ user: { id: b.me!.id, username: b.me!.username, avatar: null }, presence: 'online', directChatId: null })]);
  expect((await a.json<FriendRequestsDto>(a.get('/contacts/requests'))).outgoing).toEqual([]);
  bTab.close();
});

test('requests can be declined or cancelled; crossed requests become a friendship', async () => {
  const [a, b, c] = await registerUsers('fx', 3);
  await a.json(a.post('/contacts/requests', { username: b.me!.username }));
  const req = (await b.json<FriendRequestsDto>(b.get('/contacts/requests'))).incoming[0];
  expect((await b.delete(`/contacts/requests/${req.id}`)).status()).toBe(204);
  expect((await a.json<FriendRequestsDto>(a.get('/contacts/requests'))).outgoing).toEqual([]);

  // From a room's member list the client sends the user id instead of the name.
  await a.json(a.post('/contacts/requests', { userId: c.me!.id }));
  expect(await c.json(c.post('/contacts/requests', { username: a.me!.username }))).toEqual({ status: 'accepted' });
  expect((await c.json<ContactDto[]>(c.get('/contacts'))).map((x) => x.user.id)).toEqual([a.me!.id]);
  expect((await a.post('/contacts/requests', { username: a.me!.username })).status()).toBe(409);
});

test('personal messages only between friends; unfriending freezes the dialog but keeps its history', async () => {
  const [a, b] = await registerUsers('dm', 2);
  expect((await a.post(`/contacts/${b.me!.id}/chat`)).status()).toBe(403);

  await befriend(a, b);
  const bTab = await b.tab();
  const { chatId } = await a.json<{ chatId: string }>(a.post(`/contacts/${b.me!.id}/chat`));
  expect(await b.json(b.post(`/contacts/${a.me!.id}/chat`))).toEqual({ chatId }); // one dialog per pair
  expect(await dialogWith(a, chatId)).toMatchObject({ type: 'direct', title: b.me!.username, peer: { id: b.me!.id } });
  expect((await dialogWith(a, chatId))?.frozen).toBeUndefined();
  expect((await a.json<ContactDto[]>(a.get('/contacts')))[0].directChatId).toBe(chatId);

  const sent = await trySend(a, chatId, 'hello friend');
  expect(sent.ok).toBe(true);
  expect(await bTab.waitFor((e) => e.event === 'message:new' && (e.args[0] as MessageDto).chatId === chatId)).toBeTruthy();

  // (2.3.6) No longer friends → read-only.
  expect((await b.delete(`/contacts/${a.me!.id}`)).status()).toBe(204);
  expect((await dialogWith(a, chatId))?.frozen).toBe('not_friends');
  expect(await trySend(a, chatId, 'still there?')).toEqual({ ok: false, error: 'You can only message friends' });
  expect((await a.json<HistoryPage>(a.get(`/chats/${chatId}/messages`))).items.map((m) => m.body)).toEqual(['hello friend']);
  bTab.close();
});

test('user-to-user ban: friendship ends, the dialog freezes both ways, no contact is possible', async () => {
  const [a, b] = await registerUsers('ban', 2);
  await befriend(a, b);
  const { chatId } = await a.json<{ chatId: string }>(a.post(`/contacts/${b.me!.id}/chat`));
  const sent = await trySend(b, chatId, 'before the ban');
  expect(sent.ok).toBe(true);

  const bTab = await b.tab();
  expect((await a.post('/contacts/bans', { userId: b.me!.id })).status()).toBe(204);
  expect(await bTab.waitFor((e) => e.event === 'contacts:changed')).toBeTruthy();

  expect(await a.json<ContactDto[]>(a.get('/contacts'))).toEqual([]);
  expect(await b.json<ContactDto[]>(b.get('/contacts'))).toEqual([]);
  expect(await a.json<UserDto[]>(a.get('/contacts/bans'))).toEqual([{ id: b.me!.id, username: b.me!.username }]);
  for (const c of [a, b]) {
    expect((await dialogWith(c, chatId))?.frozen).toBe('banned');
    expect(await trySend(c, chatId, 'hello?')).toEqual({ ok: false, error: 'This conversation is frozen' });
    // History stays readable.
    expect((await c.json<HistoryPage>(c.get(`/chats/${chatId}/messages`))).items.map((m) => m.body)).toEqual(['before the ban']);
  }
  // Edits and deletes are frozen too.
  const tab = await b.tab();
  expect((await tab.ask<Ack<unknown>>('message:edit', { messageId: (sent as { data: MessageDto }).data.id, body: 'edited' })).ok).toBe(false);
  expect((await tab.ask<Ack<unknown>>('message:delete', { messageId: (sent as { data: MessageDto }).data.id })).ok).toBe(false);
  tab.close();

  // The banned user cannot reach out again: no friend request, no room invitation.
  expect((await b.post('/contacts/requests', { username: a.me!.username })).status()).toBe(403);
  const room = await b.json<ChatSummaryDto>(b.post('/rooms', { name: `p-${uniq()}`, visibility: 'private' }));
  expect((await b.post(`/rooms/${room.id}/invitations`, { username: a.me!.username })).status()).toBe(403);

  // Unban lifts the block but does not restore the friendship.
  expect((await a.delete(`/contacts/bans/${b.me!.id}`)).status()).toBe(204);
  expect((await dialogWith(a, chatId))?.frozen).toBe('not_friends');
  expect((await b.post('/contacts/requests', { username: a.me!.username })).status()).toBe(200);
  bTab.close();
});
