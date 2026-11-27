import { expect, test } from '@playwright/test';
import type { ChatMemberDto, ChatSummaryDto, ContactDto, HistoryPage, MessageDto } from '@corral/shared';
import { ApiClient, registerUsers } from '../support/api';
import { uniq } from '../support/env';
import { files } from '../support/files';
import { resetRateLimits } from '../support/limits';

/** Account removal (2.1.5). */

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

test.beforeAll(() => resetRateLimits());

test('deleting an account removes its own rooms, its memberships and its sessions; its messages elsewhere stay', async () => {
  const [doomed, other] = await registerUsers('acc', 2);
  // doomed owns a room with a file; other is a member there.
  const owned = await doomed.json<ChatSummaryDto>(doomed.post('/rooms', { name: `owned-${uniq()}`, visibility: 'public' }));
  await other.post(`/rooms/${owned.id}/join`);
  const file = await doomed.json<{ id: string; url: string }>(doomed.upload(owned.id, 'x.txt', files.text()));
  // other owns a room where doomed is a member and writes.
  const foreign = await other.json<ChatSummaryDto>(other.post('/rooms', { name: `foreign-${uniq()}`, visibility: 'public' }));
  await doomed.post(`/rooms/${foreign.id}/join`);
  // They are friends.
  await doomed.json(doomed.post('/contacts/requests', { username: other.me!.username }));
  await other.json(other.post('/contacts/requests', { username: doomed.me!.username }));

  const tab = await doomed.tab();
  const ack = await tab.ask<Ack<MessageDto>>('message:send', { chatId: foreign.id, clientId: 'x', body: 'my last words', attachments: [{ id: file.id }] });
  expect(ack.ok).toBe(false); // the file belongs to the other room
  await tab.ask('message:send', { chatId: foreign.id, clientId: 'y', body: 'my last words' });
  const second = await ApiClient.signedIn(doomed.me!.email, 'password123');
  const secondTab = await second.tab();
  const otherTab = await other.tab();

  expect((await doomed.http.delete('/api/auth/account', { data: { password: 'wrong' } })).status()).toBe(400);
  expect((await doomed.http.delete('/api/auth/account', { data: { password: 'password123' } })).status()).toBe(204);

  // Every session is gone and every tab is told.
  expect(await secondTab.waitFor((e) => e.event === 'session:revoked')).toBeTruthy();
  expect((await doomed.get('/auth/me')).status()).toBe(401);
  expect((await second.get('/auth/me')).status()).toBe(401);
  expect((await ApiClient.create().then((c) => c.post('/auth/login', { email: doomed.me!.email, password: 'password123', remember: false }))).status()).toBe(401);

  // Owned room: gone with its messages and files.
  expect(await otherTab.waitFor((e) => e.event === 'chat:membership' && (e.args[0] as { chatId: string; change: string }).chatId === owned.id)).toBeTruthy();
  expect((await other.get(`/chats/${owned.id}/messages`)).status()).toBe(404);
  expect((await other.http.get(file.url)).status()).toBe(404);

  // Other room: membership removed, messages stay with the author gone.
  const members = await other.json<ChatMemberDto[]>(other.get(`/chats/${foreign.id}/members`));
  expect(members.map((m) => m.user.id)).not.toContain(doomed.me!.id);
  const history = await other.json<HistoryPage>(other.get(`/chats/${foreign.id}/messages`));
  expect(history.items.find((m) => m.body === 'my last words')?.author).toBeNull();

  // Friend list updated.
  expect(await otherTab.waitFor((e) => e.event === 'contacts:changed')).toBeTruthy();
  expect(await other.json<ContactDto[]>(other.get('/contacts'))).toEqual([]);

  // The email and username can be registered again.
  const again = await ApiClient.create();
  expect((await again.post('/auth/register', { email: doomed.me!.email, username: doomed.me!.username, password: 'password123' })).status()).toBe(201);
  [tab, otherTab].forEach((t) => t.close());
});
