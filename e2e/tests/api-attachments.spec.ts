import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { LIMITS, type AttachmentDto, type ChatSummaryDto, type HistoryPage, type MessageDto } from '@corral/shared';
import { ApiClient, registerUsers } from '../support/api';
import { uniq } from '../support/env';
import { files } from '../support/files';
import { resetRateLimits } from '../support/limits';

/** Attachments (2.6, 3.4): upload, limits, linking, authorized download, lifecycle. */

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

let owner: ApiClient, member: ApiClient, outsider: ApiClient;
let roomId: string;

test.beforeAll(async () => {
  resetRateLimits();
  [owner, member, outsider] = await registerUsers('att', 3);
  roomId = (await owner.json<ChatSummaryDto>(owner.post('/rooms', { name: `files-${uniq()}`, visibility: 'public' }))).id;
  await member.post(`/rooms/${roomId}/join`);
});

async function upload(c: ApiClient, chatId: string, name: string, data: Buffer, mime?: string) {
  return c.json<AttachmentDto>(c.upload(chatId, name, data, mime));
}

async function sendWith(c: ApiClient, chatId: string, body: string, attachments: { id: string; comment?: string }[]) {
  const tab = await c.tab();
  const ack = await tab.ask<Ack<MessageDto>>('message:send', { chatId, clientId: uniq(), body, attachments });
  tab.close();
  return ack;
}

/** Files under FILES_DIR inside the app container. */
const filesOnDisk = (chatId: string) =>
  execFileSync('docker', ['compose', 'exec', '-T', 'app', 'sh', '-c', `ls /data/files/${chatId} 2>/dev/null | wc -l`], { cwd: resolve(__dirname, '../..') })
    .toString()
    .trim();

test('images are recognised by content; files keep their original name', async () => {
  const img = await upload(member, roomId, 'screenshot.png', files.png(), 'image/png');
  expect(img).toMatchObject({ originalName: 'screenshot.png', isImage: true, mimeType: 'image/png', sizeBytes: files.png().length, comment: null });

  const fake = await upload(member, roomId, 'not-really.png', files.text(), 'image/png');
  expect(fake.isImage).toBe(false);

  const named = await upload(member, roomId, 'отчёт v2 (final).txt', files.text('содержимое'), 'text/plain');
  expect(named).toMatchObject({ originalName: 'отчёт v2 (final).txt', isImage: false, mimeType: 'text/plain' });

  const sneaky = await upload(member, roomId, '../../etc/passwd', files.text());
  expect(sneaky.originalName).toBe('passwd');
});

test('downloads: images inline, everything else as a sandboxed download', async () => {
  const img = await upload(member, roomId, 'pic.png', files.png());
  const svg = await upload(member, roomId, 'evil.svg', files.svg(), 'image/svg+xml');
  expect(svg.isImage).toBe(false);
  await sendWith(member, roomId, '', [{ id: img.id }, { id: svg.id }]);

  const r1 = await owner.http.get(img.url);
  expect(r1.status()).toBe(200);
  expect(r1.headers()['content-type']).toBe('image/png');
  expect(r1.headers()['content-disposition']).toMatch(/^inline; filename="pic.png"/);
  expect(Buffer.compare(await r1.body(), files.png())).toBe(0);

  const r2 = await owner.http.get(svg.url);
  expect(r2.headers()['content-type']).toBe('application/octet-stream');
  expect(r2.headers()['content-disposition']).toMatch(/^attachment; filename="evil.svg"/);
  expect(r2.headers()['x-content-type-options']).toBe('nosniff');
  expect(r2.headers()['content-security-policy']).toContain('sandbox');
});

test('a message carries attachments with comments; attachment-only messages are allowed', async () => {
  const doc = await upload(member, roomId, 'spec-v3.pdf', files.bytes(2048), 'application/pdf');
  const ownerTab = await owner.tab();
  const ack = await sendWith(member, roomId, '', [{ id: doc.id, comment: 'latest requirements' }]);
  expect(ack.ok).toBe(true);
  const msg = (ack as { data: MessageDto }).data;
  expect(msg.body).toBe('');
  expect(msg.attachments).toEqual([expect.objectContaining({ id: doc.id, originalName: 'spec-v3.pdf', comment: 'latest requirements', sizeBytes: 2048 })]);
  const live = await ownerTab.waitFor((e) => e.event === 'message:new' && (e.args[0] as MessageDto).id === msg.id);
  expect((live?.args[0] as MessageDto).attachments[0].comment).toBe('latest requirements');
  const history = await owner.json<HistoryPage>(owner.get(`/chats/${roomId}/messages?limit=5`));
  expect(history.items.find((m) => m.id === msg.id)?.attachments).toHaveLength(1);
  ownerTab.close();

  const empty = await sendWith(member, roomId, '   ', []);
  expect(empty.ok).toBe(false);
});

test('only your own unsent uploads in the same chat can be attached, once', async () => {
  const mine = await upload(member, roomId, 'a.txt', files.text());
  // Someone else's upload, before it is sent: invisible and not attachable.
  expect((await owner.http.get(mine.url)).status()).toBe(404);
  expect((await sendWith(owner, roomId, 'steal', [{ id: mine.id }])).ok).toBe(false);

  const otherRoom = await owner.json<ChatSummaryDto>(owner.post('/rooms', { name: `other-${uniq()}`, visibility: 'public' }));
  await member.post(`/rooms/${otherRoom.id}/join`);
  expect((await sendWith(member, otherRoom.id, 'wrong room', [{ id: mine.id }])).ok).toBe(false);

  expect((await sendWith(member, roomId, 'ok', [{ id: mine.id }])).ok).toBe(true);
  expect((await sendWith(member, roomId, 'again', [{ id: mine.id }])).ok).toBe(false);
});

test('limits: 3 MB per image, 20 MB per file; non-members cannot upload', async () => {
  const bigImage = await member.upload(roomId, 'big.png', files.bigPng(LIMITS.IMAGE_MAX_BYTES + 1));
  expect(bigImage.status()).toBe(413);
  expect((await bigImage.json()).message).toBe('Images are limited to 3 MB');
  // The same size is fine as a plain file.
  expect((await member.upload(roomId, 'big.bin', files.bytes(LIMITS.IMAGE_MAX_BYTES + 1))).status()).toBe(201);
  expect((await member.upload(roomId, 'max.png', files.bigPng(LIMITS.IMAGE_MAX_BYTES))).status()).toBe(201);

  const huge = await member.upload(roomId, 'huge.bin', files.bytes(LIMITS.FILE_MAX_BYTES + 1));
  expect(huge.status()).toBe(413);
  expect((await member.upload(roomId, 'empty.txt', Buffer.alloc(0))).status()).toBe(400);

  expect((await outsider.upload(roomId, 'x.txt', files.text())).status()).toBe(403);
});

test('a user removed from a room loses access to its files; the files stay for the others', async () => {
  const doc = await upload(member, roomId, 'kept.txt', files.text('still here'));
  await sendWith(member, roomId, 'my file', [{ id: doc.id }]);
  expect((await member.http.get(doc.url)).status()).toBe(200);

  expect((await owner.delete(`/rooms/${roomId}/members/${member.me!.id}`)).status()).toBe(204);
  expect((await member.http.get(doc.url)).status()).toBe(403);
  const r = await owner.http.get(doc.url);
  expect(r.status()).toBe(200);
  expect((await r.body()).toString()).toBe('still here');

  await owner.delete(`/rooms/${roomId}/bans/${member.me!.id}`);
  await member.post(`/rooms/${roomId}/join`);
  expect((await member.http.get(doc.url)).status()).toBe(200);
});

test('deleting a message or a room deletes its files from disk', async () => {
  const room = await owner.json<ChatSummaryDto>(owner.post('/rooms', { name: `gone-${uniq()}`, visibility: 'public' }));
  const a = await upload(owner, room.id, 'one.txt', files.text());
  const b = await upload(owner, room.id, 'two.txt', files.text());
  const sent = (await sendWith(owner, room.id, 'one', [{ id: a.id }])) as { ok: true; data: MessageDto };
  await sendWith(owner, room.id, 'two', [{ id: b.id }]);
  expect(filesOnDisk(room.id)).toBe('2');

  const tab = await owner.tab();
  expect((await tab.ask<Ack<unknown>>('message:delete', { messageId: sent.data.id })).ok).toBe(true);
  tab.close();
  expect((await owner.http.get(a.url)).status()).toBe(404);
  await expect.poll(() => filesOnDisk(room.id)).toBe('1');

  expect((await owner.delete(`/rooms/${room.id}`)).status()).toBe(204);
  expect((await owner.http.get(b.url)).status()).toBe(404);
  await expect.poll(() => filesOnDisk(room.id)).toBe('0');
});

test('a frozen dialog takes no uploads', async () => {
  const [a, b] = await registerUsers('attdm', 2);
  await a.json(a.post('/contacts/requests', { username: b.me!.username }));
  await b.json(b.post('/contacts/requests', { username: a.me!.username }));
  const { chatId } = await a.json<{ chatId: string }>(a.post(`/contacts/${b.me!.id}/chat`));
  expect((await a.upload(chatId, 'ok.txt', files.text())).status()).toBe(201);
  await b.post('/contacts/bans', { userId: a.me!.id });
  expect((await a.upload(chatId, 'no.txt', files.text())).status()).toBe(403);
});
