import { registerUsers } from '../support/api';
import { uniq } from '../support/env';
import { expect, test } from '../support/fixtures';
import { resetRateLimits } from '../support/limits';
import { composer, contactPresence, detailsPanel, send, sidebar, topMenu } from '../support/ui';

/** Friends, personal dialogs and the user-to-user ban through the UI (2.3, 2.5.1). */

test.beforeEach(() => resetRateLimits());

test('friend request → accept → personal chat → ban freezes it for both', async ({ signIn }) => {
  const [a, b] = await registerUsers('uic', 2);
  const pa = await signIn(a.me!.email, 'password123');
  const pb = await signIn(b.me!.email, 'password123');

  // a sends a request with a message.
  await topMenu(pa).getByRole('link', { name: 'Contacts' }).click();
  const form = pa.getByRole('form', { name: 'Add friend' });
  await form.getByLabel('Username').fill(b.me!.username);
  await form.getByLabel('Message (optional)').fill('remember me?');
  await form.getByRole('button', { name: 'Send request' }).click();
  await expect(form.getByRole('status')).toHaveText(`Friend request sent to ${b.me!.username}.`);

  // b sees it live and accepts.
  await expect(topMenu(pb).getByRole('link', { name: 'Contacts 1 request' })).toBeVisible();
  await topMenu(pb).getByRole('link', { name: /Contacts/ }).click();
  const req = pb.getByRole('region', { name: 'Friend requests' });
  await expect(req).toContainText(`${a.me!.username}: “remember me?”`);
  await req.getByRole('button', { name: 'Accept' }).click();
  await expect(pb.getByRole('list', { name: 'Friends' })).toContainText(a.me!.username);

  // b sits in a room of their own. The Chat page opens the first chat when none is chosen,
  // and the new dialog would be b's only chat: it would open and be read at once.
  const room = await b.json<{ id: string; title: string }>(b.post('/rooms', { name: `uic-${uniq()}`, visibility: 'public' }));
  await pb.goto(`/?chat=${room.id}`);
  await expect(pb.getByRole('heading', { level: 2, name: `#${room.title}` })).toBeVisible();

  // Both have each other in the sidebar, with presence; a opens the dialog from there.
  await topMenu(pa).getByRole('link', { name: 'Chat' }).click();
  await expect(contactPresence(pa, b.me!.username)).toHaveAttribute('aria-label', 'online');
  await sidebar(pa).getByRole('list', { name: 'Contacts' }).getByRole('link', { name: b.me!.username }).click();
  await expect(pa.getByRole('heading', { level: 2, name: `@${b.me!.username}` })).toBeVisible();
  const hi = `hi ${uniq()}`;
  await send(pa, hi);

  // b gets an unread badge next to the contact, opens it, badge clears.
  const bContact = sidebar(pb).getByRole('list', { name: 'Contacts' }).getByRole('listitem').filter({ hasText: a.me!.username });
  await expect(bContact).toContainText('1 unread');
  await bContact.getByRole('link').click();
  await expect(pb.getByText(hi)).toBeVisible();
  await expect(bContact).not.toContainText('unread');

  // (2.3.5) b bans a from the dialog: both keep the history, neither can write.
  await detailsPanel(pb).getByRole('button', { name: 'Ban user' }).click();
  await pb.getByRole('dialog', { name: 'Ban user' }).getByRole('button', { name: 'Ban', exact: true }).click();
  for (const p of [pa, pb]) {
    await expect(p.getByRole('status').filter({ hasText: 'This conversation is frozen' })).toBeVisible();
    await expect(composer(p)).toHaveCount(0);
    await expect(p.getByText(hi)).toBeVisible();
  }
  await expect(sidebar(pa).getByRole('list', { name: 'Contacts' }).getByRole('listitem')).toHaveCount(0);
  await expect(sidebar(pa).getByText('Past dialogs')).toBeVisible();

  // a cannot send a new friend request to b.
  await topMenu(pa).getByRole('link', { name: 'Contacts' }).click();
  await form.getByLabel('Username').fill(b.me!.username);
  await form.getByRole('button', { name: 'Send request' }).click();
  await expect(form.getByRole('alert')).toHaveText('You cannot send a friend request to this user');
});

test('add friend from a room member list', async ({ signIn }) => {
  const [a, b] = await registerUsers('uim', 2);
  const room = await a.json<{ id: string; title: string }>(a.post('/rooms', { name: `meet-${uniq()}`, visibility: 'public' }));
  await b.post(`/rooms/${room.id}/join`);
  const pa = await signIn(a.me!.email, 'password123');
  const pb = await signIn(b.me!.email, 'password123');

  await sidebar(pa).getByRole('link', { name: `#${room.title}`, exact: true }).click();
  const bRow = detailsPanel(pa).getByRole('list', { name: 'Members' }).getByRole('listitem').filter({ hasText: b.me!.username });
  await bRow.getByRole('button', { name: 'Add friend' }).click();
  await expect(bRow).toContainText('request sent');

  await expect(topMenu(pb).getByRole('link', { name: 'Contacts 1 request' })).toBeVisible();
});

test('"Message" on a new friend opens the new personal chat, not another chat', async ({ signIn }) => {
  const [a, b] = await registerUsers('uid', 2);
  const room = await a.json<{ id: string }>(a.post('/rooms', { name: `busy-${uniq()}`, visibility: 'public' }));
  await b.post('/contacts/requests', { userId: a.me!.id });
  const reqs = await a.json<{ incoming: { id: string }[] }>(a.get('/contacts/requests'));
  await a.post(`/contacts/requests/${reqs.incoming[0].id}/accept`);
  const pa = await signIn(a.me!.email, 'password123');
  await expect(pa).toHaveURL(new RegExp(room.id)); // the room is the default chat

  await topMenu(pa).getByRole('link', { name: 'Contacts' }).click();
  await pa.getByRole('list', { name: 'Friends' }).getByRole('button', { name: 'Message' }).click();
  await expect(pa.getByRole('heading', { level: 2, name: `@${b.me!.username}` })).toBeVisible();
  const text = `dm ${uniq()}`;
  await send(pa, text);
  await expect(pa.getByText(text)).toBeVisible();
  await expect(pa.getByRole('heading', { level: 2, name: `@${b.me!.username}` })).toBeVisible();
});
