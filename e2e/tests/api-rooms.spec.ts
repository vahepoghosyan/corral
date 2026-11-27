import { expect, test } from '@playwright/test';
import type {
  ChatMemberDto,
  ChatMembershipChange,
  ChatSummaryDto,
  HistoryPage,
  MessageDto,
  RoomBanDto,
  RoomCatalogItemDto,
  RoomDetailsDto,
  RoomInvitationDto,
  UserDto,
} from '@corral/shared';
import { ApiClient, registerUsers, type RecordedEvent } from '../support/api';
import { uniq } from '../support/env';
import { resetRateLimits } from '../support/limits';

/** Rooms (2.4) and moderation of messages (2.5.4, 2.5.5) over HTTP + sockets. */

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

let owner: ApiClient, admin: ApiClient, member: ApiClient, outsider: ApiClient;

test.beforeAll(async () => {
  resetRateLimits();
  [owner, admin, member, outsider] = await registerUsers('room', 4);
});

const membership = (chatId: string, change: ChatMembershipChange['change'], userId?: string) => (e: RecordedEvent) => {
  if (e.event !== 'chat:membership') return false;
  const p = e.args[0] as ChatMembershipChange;
  return p.chatId === chatId && p.change === change && (userId === undefined || p.userId === userId);
};

/** A public room owned by `owner`, with `admin` as admin and `member` as member. */
async function setupRoom(visibility: 'public' | 'private' = 'public') {
  const name = `r-${uniq()}`;
  const room = await owner.json<ChatSummaryDto>(owner.post('/rooms', { name, description: 'test room', visibility }));
  for (const c of [admin, member]) {
    if (visibility === 'public') expect((await c.post(`/rooms/${room.id}/join`)).status()).toBe(204);
    else {
      await owner.json(owner.post(`/rooms/${room.id}/invitations`, { username: c.me!.username }));
      const inv = (await c.json<RoomInvitationDto[]>(c.get('/invitations'))).find((i) => i.room.id === room.id)!;
      await c.json(c.post(`/invitations/${inv.id}/accept`));
    }
  }
  expect((await owner.http.put(`/api/rooms/${room.id}/admins/${admin.me!.id}`)).status()).toBe(204);
  return { ...room, name };
}

async function send(c: ApiClient, chatId: string, body: string): Promise<MessageDto> {
  const tab = await c.tab();
  const ack = await tab.ask<Ack<MessageDto>>('message:send', { chatId, clientId: uniq(), body });
  tab.close();
  if (!ack.ok) throw new Error(ack.error);
  return ack.data;
}

test.describe('create and settings', () => {
  test('any user creates a room and becomes its owner; names are unique case-insensitively', async () => {
    const name = `Create-${uniq()}`;
    const res = await member.post('/rooms', { name, description: 'hello', visibility: 'public' });
    expect(res.status()).toBe(201);
    const room = (await res.json()) as ChatSummaryDto;
    const details = await member.json<RoomDetailsDto>(member.get(`/rooms/${room.id}`));
    expect(details).toMatchObject({ name, description: 'hello', visibility: 'public', owner: { id: member.me!.id }, memberCount: 1, myRole: 'owner' });
    expect((await member.json<ChatSummaryDto[]>(member.get('/chats'))).some((c) => c.id === room.id)).toBe(true);

    const dup = await outsider.post('/rooms', { name: name.toUpperCase(), visibility: 'public' });
    expect(dup.status()).toBe(409);
    expect((await outsider.post('/rooms', { name: 'has space', visibility: 'public' })).status()).toBe(400);
  });

  test('only the owner changes settings; renaming to a taken name is refused', async () => {
    const room = await setupRoom();
    expect((await admin.http.patch(`/api/rooms/${room.id}`, { data: { description: 'nope' } })).status()).toBe(403);
    const other = await owner.json<ChatSummaryDto>(owner.post('/rooms', { name: `o-${uniq()}`, visibility: 'public' }));
    expect((await owner.http.patch(`/api/rooms/${room.id}`, { data: { name: other.title } })).status()).toBe(409);

    const tab = await member.tab();
    expect((await owner.http.patch(`/api/rooms/${room.id}`, { data: { description: 'new desc', visibility: 'private' } })).status()).toBe(204);
    expect(await tab.waitFor(membership(room.id, 'updated'))).toBeTruthy();
    expect(await member.json<RoomDetailsDto>(member.get(`/rooms/${room.id}`))).toMatchObject({ description: 'new desc', visibility: 'private' });
    tab.close();
  });
});

test.describe('public and private rooms', () => {
  test('private rooms stay out of the catalog and cannot be joined without an invitation', async () => {
    const room = await setupRoom('private');
    const catalog = await outsider.json<RoomCatalogItemDto[]>(outsider.get(`/rooms?q=${room.name}`));
    expect(catalog).toHaveLength(0);
    expect((await outsider.post(`/rooms/${room.id}/join`)).status()).toBe(404);
    expect((await outsider.get(`/rooms/${room.id}`)).status()).toBe(404);
  });

  test('invitation: any member invites by username; the invitee accepts and joins live', async () => {
    const room = await setupRoom('private');
    const tab = await outsider.tab();
    expect((await member.post(`/rooms/${room.id}/invitations`, { username: outsider.me!.username })).status()).toBe(204);
    expect(await tab.waitFor((e) => e.event === 'invitations:changed')).toBeTruthy();

    const invs = await outsider.json<RoomInvitationDto[]>(outsider.get('/invitations'));
    const inv = invs.find((i) => i.room.id === room.id)!;
    expect(inv).toMatchObject({ room: { name: room.name }, inviter: { id: member.me!.id } });
    expect((await member.post(`/rooms/${room.id}/invitations`, { username: 'nobody-' + uniq() })).status()).toBe(404);

    expect(await outsider.json(outsider.post(`/invitations/${inv.id}/accept`))).toEqual({ chatId: room.id });
    expect(await tab.waitFor(membership(room.id, 'joined', outsider.me!.id))).toBeTruthy();
    const msg = await send(member, room.id, 'welcome aboard');
    expect(await tab.waitFor((e) => e.event === 'message:new' && (e.args[0] as MessageDto).id === msg.id)).toBeTruthy();
    expect((await member.post(`/rooms/${room.id}/invitations`, { username: outsider.me!.username })).status()).toBe(409);
    tab.close();
    await outsider.post(`/rooms/${room.id}/leave`);
  });

  test('declining removes the invitation; public rooms can be invited to as well', async () => {
    const priv = await setupRoom('private');
    await owner.json(owner.post(`/rooms/${priv.id}/invitations`, { username: outsider.me!.username }));
    const inv = (await outsider.json<RoomInvitationDto[]>(outsider.get('/invitations'))).find((i) => i.room.id === priv.id)!;
    expect((await outsider.delete(`/invitations/${inv.id}`)).status()).toBe(204);
    expect((await outsider.json<RoomInvitationDto[]>(outsider.get('/invitations'))).some((i) => i.room.id === priv.id)).toBe(false);

    // Public rooms are open to everyone, but members may still invite someone directly.
    const pub = await setupRoom('public');
    expect((await owner.post(`/rooms/${pub.id}/invitations`, { username: outsider.me!.username })).ok()).toBe(true);
    const pubInv = (await outsider.json<RoomInvitationDto[]>(outsider.get('/invitations'))).find((i) => i.room.id === pub.id)!;
    expect((await outsider.json<{ chatId: string }>(outsider.post(`/invitations/${pubInv.id}/accept`))).chatId).toBe(pub.id);
    expect((await outsider.get(`/chats/${pub.id}/messages`)).ok()).toBe(true);
    expect((await outsider.post(`/rooms/${pub.id}/leave`)).status()).toBe(204);
  });

  test('members leave freely; the owner cannot leave their own room', async () => {
    const room = await setupRoom();
    const res = await owner.post(`/rooms/${room.id}/leave`);
    expect(res.status()).toBe(403);
    expect((await res.json()).message).toMatch(/owner cannot leave/i);

    expect((await member.post(`/rooms/${room.id}/leave`)).status()).toBe(204);
    expect((await member.get(`/chats/${room.id}/messages`)).status()).toBe(403);
    expect((await member.post(`/rooms/${room.id}/join`)).status()).toBe(204);
  });
});

test.describe('moderation', () => {
  test('removing a member is a ban: access is lost at once and rejoining needs an unban', async () => {
    const room = await setupRoom();
    const tab = await member.tab();
    const ownerTab = await owner.tab();

    expect((await member.delete(`/rooms/${room.id}/members/${outsider.me!.id}`)).status()).toBe(403);
    expect((await admin.delete(`/rooms/${room.id}/members/${member.me!.id}`)).status()).toBe(204);
    expect(await tab.waitFor(membership(room.id, 'removed', member.me!.id))).toBeTruthy();

    // No more live messages, no history, no members list, no rejoin.
    tab.clear();
    const after = await send(owner, room.id, 'after removal');
    expect(await ownerTab.waitFor((e) => e.event === 'message:new' && (e.args[0] as MessageDto).id === after.id)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(tab.events.some((e) => e.event === 'message:new')).toBe(false);
    expect((await member.get(`/chats/${room.id}/messages`)).status()).toBe(403);
    expect((await member.get(`/chats/${room.id}/members`)).status()).toBe(403);
    const rejoin = await member.post(`/rooms/${room.id}/join`);
    expect(rejoin.status()).toBe(403);
    expect((await rejoin.json()).message).toMatch(/banned/);

    // Ban list shows who banned whom; only admins see it.
    expect((await member.get(`/rooms/${room.id}/bans`)).status()).toBe(403);
    const bans = await owner.json<RoomBanDto[]>(owner.get(`/rooms/${room.id}/bans`));
    expect(bans).toEqual([expect.objectContaining({ user: { id: member.me!.id, username: member.me!.username }, bannedBy: { id: admin.me!.id, username: admin.me!.username } })]);

    expect((await admin.delete(`/rooms/${room.id}/bans/${member.me!.id}`)).status()).toBe(204);
    expect(await owner.json<RoomBanDto[]>(owner.get(`/rooms/${room.id}/bans`))).toEqual([]);
    expect((await member.post(`/rooms/${room.id}/join`)).status()).toBe(204);
    [tab, ownerTab].forEach((t) => t.close());
  });

  test('a banned user cannot get back in through an invitation', async () => {
    const room = await setupRoom('private');
    expect((await owner.post(`/rooms/${room.id}/bans`, { userId: member.me!.id })).status()).toBe(204);
    expect((await admin.post(`/rooms/${room.id}/invitations`, { username: member.me!.username })).status()).toBe(403);
  });

  test('roles: nobody acts on the owner; admins cannot ban admins but can demote them; the owner can do both', async () => {
    const room = await setupRoom();
    expect((await admin.delete(`/rooms/${room.id}/members/${owner.me!.id}`)).status()).toBe(403);
    expect((await admin.delete(`/rooms/${room.id}/admins/${owner.me!.id}`)).status()).toBe(403);
    expect((await owner.delete(`/rooms/${room.id}/members/${owner.me!.id}`)).status()).toBe(403);

    // Make member an admin; a fellow admin may not ban them, but may demote them.
    const tab = await member.tab();
    expect((await admin.http.put(`/api/rooms/${room.id}/admins/${member.me!.id}`)).status()).toBe(204);
    expect(await tab.waitFor(membership(room.id, 'role', member.me!.id))).toBeTruthy();
    expect((await member.json<RoomDetailsDto>(member.get(`/rooms/${room.id}`))).myRole).toBe('admin');
    expect((await admin.delete(`/rooms/${room.id}/members/${member.me!.id}`)).status()).toBe(403);
    expect((await admin.delete(`/rooms/${room.id}/admins/${member.me!.id}`)).status()).toBe(204);
    expect((await member.json<RoomDetailsDto>(member.get(`/rooms/${room.id}`))).myRole).toBe('member');

    // The owner removes an admin outright.
    expect((await owner.delete(`/rooms/${room.id}/members/${admin.me!.id}`)).status()).toBe(204);
    const members = await owner.json<ChatMemberDto[]>(owner.get(`/chats/${room.id}/members`));
    expect(members.map((m) => m.user.id)).not.toContain(admin.me!.id);
    tab.close();
  });

  test('only the owner deletes the room; messages go with it and every tab is told', async () => {
    const room = await setupRoom();
    await send(member, room.id, 'soon gone');
    const tab = await member.tab();
    expect((await admin.delete(`/rooms/${room.id}`)).status()).toBe(403);
    expect((await owner.delete(`/rooms/${room.id}`)).status()).toBe(204);
    expect(await tab.waitFor(membership(room.id, 'deleted'))).toBeTruthy();
    expect((await owner.get(`/chats/${room.id}/messages`)).status()).toBe(404);
    expect((await member.json<ChatSummaryDto[]>(member.get('/chats'))).some((c) => c.id === room.id)).toBe(false);
    tab.close();
  });
});

test.describe('editing and deleting messages', () => {
  test('authors edit their own messages; everyone gets the update with an edited mark', async () => {
    const room = await setupRoom();
    const msg = await send(member, room.id, 'tpyo');
    const [mt, ot] = [await member.tab(), await owner.tab()];

    const denied = await ot.ask<Ack<MessageDto>>('message:edit', { messageId: msg.id, body: 'hijack' });
    expect(denied).toEqual({ ok: false, error: 'You can only edit your own messages' });

    const ack = await mt.ask<Ack<MessageDto>>('message:edit', { messageId: msg.id, body: 'typo fixed' });
    expect(ack.ok && ack.data.body).toBe('typo fixed');
    expect(ack.ok && ack.data.editedAt).toBeTruthy();
    const update = await ot.waitFor((e) => e.event === 'message:updated' && (e.args[0] as MessageDto).id === msg.id);
    expect((update?.args[0] as MessageDto).body).toBe('typo fixed');
    const history = await owner.json<HistoryPage>(owner.get(`/chats/${room.id}/messages?limit=5`));
    expect(history.items.find((m) => m.id === msg.id)?.editedAt).toBeTruthy();
    [mt, ot].forEach((t) => t.close());
  });

  test('authors and room admins delete messages; other members cannot', async () => {
    const room = await setupRoom();
    const [mine, theirs] = [await send(member, room.id, 'mine'), await send(owner, room.id, 'theirs')];
    const [mt, at] = [await member.tab(), await admin.tab()];

    expect(await mt.ask<Ack<unknown>>('message:delete', { messageId: theirs.id })).toEqual({ ok: false, error: 'You can only delete your own messages' });
    expect((await mt.ask<Ack<unknown>>('message:delete', { messageId: mine.id })).ok).toBe(true);
    expect((await at.ask<Ack<unknown>>('message:delete', { messageId: theirs.id })).ok).toBe(true);
    expect(await mt.waitFor((e) => e.event === 'message:deleted' && (e.args[0] as { messageId: number }).messageId === theirs.id)).toBeTruthy();

    const ids = (await owner.json<HistoryPage>(owner.get(`/chats/${room.id}/messages`))).items.map((m) => m.id);
    expect(ids).not.toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
    [mt, at].forEach((t) => t.close());
  });

  test('deleting an unread message gives the reader their counter back', async () => {
    const room = await setupRoom();
    const unread = () => member.json<ChatSummaryDto[]>(member.get('/chats')).then((l) => l.find((c) => c.id === room.id)!.unreadCount);
    const base = await unread();
    const msg = await send(owner, room.id, 'oops');
    expect(await unread()).toBe(base + 1);
    const ot = await owner.tab();
    await ot.ask('message:delete', { messageId: msg.id });
    expect(await unread()).toBe(base);
    ot.close();
  });
});

test('user search autocompletes usernames for invitations, never returning the caller', async () => {
  const runId = member.me!.username.split('_').pop()!;
  const names = (users: UserDto[]) => users.map((u) => u.username);

  // Substring match across this run's users; the caller is left out.
  const found = names(await owner.json<UserDto[]>(owner.get(`/users?q=${runId}`)));
  expect(found).toEqual(expect.arrayContaining([admin.me!.username, member.me!.username, outsider.me!.username]));
  expect(found).not.toContain(owner.me!.username);

  // Case-insensitive; prefix matches rank first.
  const prefix = names(await owner.json<UserDto[]>(owner.get(`/users?q=${member.me!.username.toUpperCase()}`)));
  expect(prefix[0]).toBe(member.me!.username);

  // LIKE wildcards are literal; an empty query returns nothing; no emails leak.
  expect(await owner.json<UserDto[]>(owner.get('/users?q=%25'))).toEqual([]);
  expect(await owner.json<UserDto[]>(owner.get('/users?q='))).toEqual([]);
  const [first] = await owner.json<Record<string, unknown>[]>(owner.get(`/users?q=${runId}`));
  expect(Object.keys(first).sort()).toEqual(['avatar', 'id', 'username']);

  const anon = await ApiClient.create('anon');
  expect((await anon.get(`/users?q=${runId}`)).status()).toBe(401);
});
