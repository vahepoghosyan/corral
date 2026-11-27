import { expect, test } from '@playwright/test';
import type { MeDto, SessionDto } from '@corral/shared';
import { ApiClient, resetLinkFrom, waitForMail } from '../support/api';
import { demo, uniq } from '../support/env';

/** Auth and sessions over HTTP + socket handshake (2.1, 2.2.4). */

test('unauthenticated requests and sockets are refused; health stays public', async () => {
  const anon = await ApiClient.create('anon');
  expect((await anon.get('/auth/me')).status()).toBe(401);
  expect((await anon.get('/chats')).status()).toBe(401);
  expect((await anon.get('/health')).status()).toBe(200);
  await expect(anon.tab()).rejects.toThrow('unauthorized');
});

test('registration validates input and enforces unique email and username', async () => {
  const id = uniq();
  const c = await ApiClient.create();
  const weak = await c.post('/auth/register', { email: `u-${id}@example.com`, username: `u_${id}`, password: 'short' });
  expect(weak.status()).toBe(400);
  expect(JSON.stringify(await weak.json())).toContain('at least 8');

  const ok = await c.post('/auth/register', { email: `U-${id}@Example.com`, username: `u_${id}`, password: 'password123' });
  expect(ok.status()).toBe(201);
  expect(((await ok.json()) as MeDto).email).toBe(`u-${id}@example.com`);
  const cookie = ok.headers()['set-cookie'];
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);

  const other = await ApiClient.create();
  const dupEmail = await other.post('/auth/register', { email: `u-${id}@example.com`, username: `v_${id}`, password: 'password123' });
  expect(dupEmail.status()).toBe(409);
  expect((await dupEmail.json()).message).toMatch(/email/);
  const dupName = await other.post('/auth/register', { email: `v-${id}@example.com`, username: `U_${id.toUpperCase()}`, password: 'password123' });
  expect(dupName.status()).toBe(409);
  expect((await dupName.json()).message).toMatch(/username/);
});

test('"keep me signed in" decides between a persistent and a browser-session cookie', async () => {
  const a = await ApiClient.create();
  expect((await a.post('/auth/login', { ...demo('alice'), password: 'wrong', remember: true })).status()).toBe(401);
  const remembered = await a.post('/auth/login', { email: 'ALICE@example.com', password: demo('alice').password, remember: true });
  expect(remembered.status()).toBe(200);
  expect(remembered.headers()['set-cookie']).toMatch(/Expires=/i);

  const b = await ApiClient.create();
  const session = await b.post('/auth/login', { email: demo('bob').email, password: demo('bob').password, remember: false });
  expect(session.headers()['set-cookie']).not.toMatch(/Expires=/i);
});

test('forged X-Forwarded-For does not change the recorded client IP', async () => {
  const c = await ApiClient.create('xff');
  await c.http.post('/api/auth/login', {
    data: { email: demo('carol').email, password: demo('carol').password, remember: false },
    headers: { 'x-forwarded-for': '203.0.113.99' },
  });
  const sessions = await c.json<SessionDto[]>(c.get('/sessions'));
  expect(sessions.find((s) => s.current)?.ip).not.toBe('203.0.113.99');
});

test('logout kills the cookie; revoking another session disconnects its tabs', async () => {
  const main = await ApiClient.signedIn(demo('dave').email, demo('dave').password, 'dave-main');
  const other = await ApiClient.signedIn(demo('dave').email, demo('dave').password, 'dave-other');
  const otherTab = await other.tab();

  const sessions = await main.json<SessionDto[]>(main.get('/sessions'));
  const target = sessions.find((s) => !s.current && s.userAgent === 'e2e/dave-other');
  expect(sessions.some((s) => s.current)).toBe(true);
  expect(target).toBeTruthy();

  const bob = await ApiClient.signedIn(demo('bob').email, demo('bob').password);
  expect((await bob.delete(`/sessions/${target!.id}`)).status()).toBe(404);

  expect((await main.delete(`/sessions/${target!.id}`)).status()).toBe(204);
  expect(await otherTab.waitFor((e) => e.event === 'session:revoked')).toBeTruthy();
  await expect.poll(() => otherTab.socket.connected).toBe(false);
  expect((await other.get('/auth/me')).status()).toBe(401);

  expect((await main.post('/auth/logout')).status()).toBe(204);
  expect((await main.get('/auth/me')).status()).toBe(401);
});

test('password change keeps this session and signs out the others', async () => {
  const id = uniq();
  const email = `pc-${id}@example.com`;
  const a = await ApiClient.create();
  await a.json(a.post('/auth/register', { email, username: `pc_${id}`, password: 'password123' }));
  const b = await ApiClient.signedIn(email, 'password123');

  expect((await a.post('/auth/password/change', { currentPassword: 'wrong', newPassword: 'newpassword1' })).status()).toBe(400);
  expect((await a.post('/auth/password/change', { currentPassword: 'password123', newPassword: 'newpassword1' })).status()).toBe(204);
  expect((await a.get('/auth/me')).status()).toBe(200);
  expect((await b.get('/auth/me')).status()).toBe(401);
  await ApiClient.signedIn(email, 'newpassword1');
});

test('password reset: mailed single-use link, signs out everywhere, no account enumeration', async () => {
  const id = uniq();
  const email = `pr-${id}@example.com`;
  const user = await ApiClient.create();
  await user.json(user.post('/auth/register', { email, username: `pr_${id}`, password: 'password123' }));

  const anon = await ApiClient.create();
  expect((await anon.post('/auth/password/forgot', { email: `nobody-${id}@example.com` })).status()).toBe(204);
  expect((await anon.post('/auth/password/forgot', { email })).status()).toBe(204);

  const link = resetLinkFrom(await waitForMail(email));
  const token = new URL(link).searchParams.get('token')!;
  expect((await anon.post('/auth/password/reset', { token: 'x'.repeat(43), password: 'resetpass1' })).status()).toBe(400);
  expect((await anon.post('/auth/password/reset', { token, password: 'resetpass1' })).status()).toBe(204);
  expect((await anon.post('/auth/password/reset', { token, password: 'resetpass2' })).status()).toBe(400);
  expect((await user.get('/auth/me')).status()).toBe(401);
  await ApiClient.signedIn(email, 'resetpass1');
});
