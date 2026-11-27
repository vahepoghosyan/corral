import { expect, test } from '@playwright/test';
import { LIMITS, type ChatMemberDto, type ChatSummaryDto, type ContactDto, type MeDto, type UserDto } from '@corral/shared';
import { ApiClient, registerUsers } from '../support/api';
import { uniq } from '../support/env';
import { files } from '../support/files';
import { resetRateLimits } from '../support/limits';

/** Profile pictures: upload, validation, signed-in-only download, live update, removal, account deletion. */

let me: ApiClient, mate: ApiClient, friend: ApiClient;
let roomId: string;

const putAvatar = (c: ApiClient, data: Buffer, name = 'a.png', mimeType = 'image/png') =>
  c.http.put('/api/users/me/avatar', { multipart: { file: { name, mimeType, buffer: data } } });

test.beforeAll(async () => {
  resetRateLimits();
  [me, mate, friend] = await registerUsers('ava', 3);
  roomId = (await me.json<ChatSummaryDto>(me.post('/rooms', { name: `faces-${uniq()}`, visibility: 'public' }))).id;
  await mate.post(`/rooms/${roomId}/join`);
  await friend.post('/contacts/requests', { userId: me.me!.id });
  const reqs = await me.json<{ incoming: { id: string }[] }>(me.get('/contacts/requests'));
  await me.post(`/contacts/requests/${reqs.incoming[0].id}/accept`);
});

test('without a picture the user has avatar null and the image is 404', async () => {
  const self = await me.json<MeDto>(me.get('/auth/me'));
  expect(self.avatar).toBeNull();
  expect((await mate.get(`/users/${me.me!.id}/avatar`)).status()).toBe(404);
});

test('upload: room mates and friends are told live; lists carry the version; the image is served to signed-in users only', async () => {
  const [mateTab, friendTab] = [await mate.tab(), await friend.tab()];

  const updated = await me.json<UserDto>(putAvatar(me, files.png()));
  expect(updated).toMatchObject({ id: me.me!.id, username: me.me!.username });
  expect(updated.avatar).toEqual(expect.any(String));

  for (const tab of [mateTab, friendTab]) {
    const ev = await tab.waitFor((e) => e.event === 'user:updated');
    expect(ev?.args[0]).toEqual(updated);
    tab.close();
  }

  expect((await me.json<MeDto>(me.get('/auth/me'))).avatar).toBe(updated.avatar);
  const members = await mate.json<ChatMemberDto[]>(mate.get(`/chats/${roomId}/members`));
  expect(members.find((m) => m.user.id === me.me!.id)?.user.avatar).toBe(updated.avatar);
  const contacts = await friend.json<ContactDto[]>(friend.get('/contacts'));
  expect(contacts.find((c) => c.user.id === me.me!.id)?.user.avatar).toBe(updated.avatar);

  const img = await mate.get(`/users/${me.me!.id}/avatar?v=${updated.avatar}`);
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toBe('image/png');
  expect(img.headers()['x-content-type-options']).toBe('nosniff');
  expect(Buffer.from(await img.body()).equals(files.png())).toBe(true);

  const anonymous = await ApiClient.create('anon');
  expect((await anonymous.get(`/users/${me.me!.id}/avatar`)).status()).toBe(401);
});

test('only real raster images are accepted, within the size cap', async () => {
  expect((await putAvatar(me, files.text('not an image'), 'a.png')).status()).toBe(400);
  expect((await putAvatar(me, files.svg(), 'a.svg', 'image/svg+xml')).status()).toBe(400);
  expect((await putAvatar(me, files.bigPng(LIMITS.AVATAR_MAX_BYTES + 10))).status()).toBe(413);
});

test('a new picture gets a new version; removing it clears it for everyone', async () => {
  const first = (await me.json<MeDto>(me.get('/auth/me'))).avatar;
  const second = await me.json<UserDto>(putAvatar(me, files.png()));
  expect(second.avatar).not.toBe(first);

  const tab = await mate.tab();
  const removed = await me.json<UserDto>(me.delete('/users/me/avatar'));
  expect(removed.avatar).toBeNull();
  expect((await tab.waitFor((e) => e.event === 'user:updated' && (e.args[0] as UserDto).avatar === null))?.args[0]).toEqual(removed);
  tab.close();
  expect((await mate.get(`/users/${me.me!.id}/avatar`)).status()).toBe(404);
});
