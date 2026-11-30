import type { Page } from '@playwright/test';
import { registerUsers, type ApiClient } from '../support/api';
import { uniq } from '../support/env';
import { expect, test } from '../support/fixtures';
import { resetRateLimits } from '../support/limits';
import { detailsPanel, memberPresence, membersPanel, openChat, send, sidebar, topMenu } from '../support/ui';

/** Rooms through the UI (2.4, 4.5): create, invite, manage, moderate, edit/delete messages. */

let owner: ApiClient, member: ApiClient;
test.beforeEach(async () => {
  resetRateLimits();
  [owner, member] = await registerUsers('uir', 2);
});

const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });

async function createRoom(page: Page, name: string, visibility: 'Public' | 'Private') {
  await sidebar(page).getByRole('button', { name: 'Create room' }).click();
  const d = dialog(page, 'Create room');
  await d.getByLabel('Room name').fill(name);
  await d.getByLabel('Description').fill(`about ${name}`);
  await d.getByRole('radio', { name: new RegExp(visibility) }).check();
  await d.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { level: 2, name: `#${name}` })).toBeVisible();
}

async function confirmModal(page: Page, button: string) {
  await page.getByRole('dialog').last().getByRole('button', { name: button, exact: true }).click();
}

test('private room: create, invite by username, invitee accepts and both chat', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const m = await signIn(member.me!.email, 'password123');
  const name = `priv-${uniq()}`;
  await createRoom(o, name, 'Private');
  await expect(detailsPanel(o)).toContainText('Private room');
  await expect(detailsPanel(o).getByRole('button', { name: 'Leave room' })).toHaveCount(0); // (2.4.5) owner cannot leave

  await detailsPanel(o).getByRole('button', { name: 'Invite user' }).click();
  await dialog(o, `Invite to #${name}`).getByLabel('Invite by username').fill(member.me!.username);
  await dialog(o, `Invite to #${name}`).getByRole('button', { name: 'Send invite' }).click();
  await expect(dialog(o, `Invite to #${name}`).getByRole('status')).toHaveText(`Invitation sent to ${member.me!.username}.`);
  await dialog(o, `Invite to #${name}`).getByRole('button', { name: 'Close' }).click();

  // The invitee sees it live: badge in the top menu and the invitation in the sidebar.
  await expect(topMenu(m).getByRole('link', { name: 'Private rooms 1 invitation' })).toBeVisible();
  const invitations = sidebar(m).getByRole('region', { name: 'Invitations' });
  await expect(invitations).toContainText(`#${name} from ${owner.me!.username}`);
  await invitations.getByRole('button', { name: 'Accept' }).click();
  await expect(m.getByRole('heading', { level: 2, name: `#${name}` })).toBeVisible();
  await expect(memberPresence(o, member.me!.username)).toHaveAttribute('aria-label', 'online');

  const text = `hello ${uniq()}`;
  await send(m, text);
  await expect(o.getByText(text)).toBeVisible();
});

test('Manage room: make admin, ban (the banned user is moved out live), ban list, unban', async ({ signIn }) => {
  const [third] = await registerUsers('uir3', 1);
  const o = await signIn(owner.me!.email, 'password123');
  const name = `mod-${uniq()}`;
  await createRoom(o, name, 'Public');
  const roomId = new URL(o.url()).searchParams.get('chat')!;
  for (const c of [member, third]) await c.post(`/rooms/${roomId}/join`);
  const m = await signIn(member.me!.email, 'password123');
  const t = await signIn(third.me!.email, 'password123');
  await openChat(m, `#${name}`);
  await openChat(t, `#${name}`);

  // Owner: make `member` an admin.
  await detailsPanel(o).getByRole('button', { name: 'Manage room' }).click();
  const manage = dialog(o, `Manage room: #${name}`);
  const row = (u: string) => manage.getByRole('row').filter({ hasText: u });
  await expect(row(owner.me!.username)).toContainText('Owner');
  await row(member.me!.username).getByRole('button', { name: 'Make admin' }).click();
  await expect(row(member.me!.username)).toContainText('Admin');
  await manage.getByRole('button', { name: 'Close' }).click();
  await expect(detailsPanel(m).getByRole('button', { name: 'Manage room' })).toBeVisible();

  // The new admin bans `third` through the modal.
  await detailsPanel(m).getByRole('button', { name: 'Manage room' }).click();
  const mManage = dialog(m, `Manage room: #${name}`);
  await expect(mManage.getByRole('row').filter({ hasText: owner.me!.username }).getByRole('button')).toHaveCount(0);
  await mManage.getByRole('row').filter({ hasText: third.me!.username }).getByRole('button', { name: 'Ban' }).click();
  await confirmModal(m, 'Ban');

  // (2.4.8) The banned user loses the room at once.
  await expect(t.getByRole('alert').filter({ hasText: `You were removed from #${name}` })).toBeVisible();
  await expect(sidebar(t).getByRole('link', { name: `#${name}`, exact: true })).toHaveCount(0);
  await expect(membersPanel(o).getByRole('listitem').filter({ hasText: third.me!.username })).toHaveCount(0);

  // Ban list shows who banned them; unban.
  await mManage.getByRole('tab', { name: 'Banned users' }).click();
  const banRow = mManage.getByRole('row').filter({ hasText: third.me!.username });
  await expect(banRow).toContainText(member.me!.username);
  await banRow.getByRole('button', { name: 'Unban' }).click();
  await expect(mManage.getByText('Nobody is banned.')).toBeVisible();
});

test('edit shows a gray "edited" mark; admins delete others\' messages, members only their own', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const name = `msg-${uniq()}`;
  await createRoom(o, name, 'Public');
  const roomId = new URL(o.url()).searchParams.get('chat')!;
  await member.post(`/rooms/${roomId}/join`);
  const m = await signIn(member.me!.email, 'password123');
  await openChat(m, `#${name}`);

  const mine = `typo ${uniq()}`;
  await send(m, mine);
  const row = (p: Page, text: string) => p.locator('[data-index]').filter({ hasText: text });
  await expect(row(o, mine)).toBeVisible();
  await expect(row(o, mine).getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(row(o, mine).getByRole('button', { name: 'Delete' })).toBeVisible(); // owner is an admin

  await row(m, mine).getByRole('button', { name: 'Edit' }).click();
  await m.getByLabel('Edit message').fill('fixed text');
  await m.getByLabel('Edit message').press('Enter');
  await expect(row(o, 'fixed text')).toContainText('(edited)');
  // (2.5.4) gray: the theme's neutral gray (#5d6966 in the light theme), still 4.5:1 on every ground.
  await expect(row(o, 'fixed text').getByText('(edited)')).toHaveCSS('color', 'rgb(93, 105, 102)');

  const ownerMsg = `from owner ${uniq()}`;
  await send(o, ownerMsg);
  await expect(row(m, ownerMsg)).toBeVisible();
  await expect(row(m, ownerMsg).getByRole('button', { name: 'Delete' })).toHaveCount(0);

  // Admin deletes the member's message (modal confirmation); it disappears for everyone.
  await row(o, 'fixed text').getByRole('button', { name: 'Delete' }).click();
  await expect(o.getByRole('dialog', { name: 'Delete message' })).toContainText(`by ${member.me!.username}`);
  await confirmModal(o, 'Delete');
  await expect(row(m, 'fixed text')).toHaveCount(0);
  await expect(row(o, 'fixed text')).toHaveCount(0);
});

test('members leave from the panel; the owner deletes the room and members are told', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const name = `del-${uniq()}`;
  await createRoom(o, name, 'Public');
  const roomId = new URL(o.url()).searchParams.get('chat')!;
  await member.post(`/rooms/${roomId}/join`);
  const m = await signIn(member.me!.email, 'password123');
  await openChat(m, `#${name}`);

  await detailsPanel(m).getByRole('button', { name: 'Leave room' }).click();
  await confirmModal(m, 'Leave');
  await expect(sidebar(m).getByRole('link', { name: `#${name}`, exact: true })).toHaveCount(0);
  await member.post(`/rooms/${roomId}/join`);
  await m.reload();
  await openChat(m, `#${name}`);

  await detailsPanel(o).getByRole('button', { name: 'Manage room' }).click();
  const manage = dialog(o, `Manage room: #${name}`);
  await manage.getByRole('tab', { name: 'Settings' }).click();
  await manage.getByLabel('Description').fill('renamed soon');
  await manage.getByRole('button', { name: 'Save changes' }).click();
  await expect(manage.getByRole('status')).toHaveText('Saved.');
  await expect(m.getByText('renamed soon')).toBeVisible();

  await manage.getByRole('button', { name: 'Delete room' }).click();
  await confirmModal(o, 'Delete room');
  await expect(m.getByRole('alert').filter({ hasText: `Room #${name} was deleted.` })).toBeVisible();
  await expect(sidebar(m).getByRole('link', { name: `#${name}`, exact: true })).toHaveCount(0);
  await expect(sidebar(o).getByRole('link', { name: `#${name}`, exact: true })).toHaveCount(0);
});

test('invite dialog suggests existing users as you type; members are not suggested', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const name = `sugg-${uniq()}`;
  await createRoom(o, name, 'Private');
  await detailsPanel(o).getByRole('button', { name: 'Invite user' }).click();
  const d = dialog(o, `Invite to #${name}`);
  const input = d.getByRole('combobox', { name: 'Invite by username' });

  // Type part of the name, pick it from the list with the keyboard.
  await input.fill(member.me!.username.slice(0, -3));
  const options = d.getByRole('listbox', { name: 'Matching users' }).getByRole('option');
  await expect(options.filter({ hasText: member.me!.username })).toBeVisible();
  await expect(options.filter({ hasText: owner.me!.username })).toHaveCount(0); // the owner is already a member

  // The list floats over the dialog (its height does not change), and a fully typed name stays listed.
  const height = (await d.boundingBox())!.height;
  await input.fill(member.me!.username);
  await expect(options.filter({ hasText: member.me!.username })).toBeVisible();
  expect((await d.boundingBox())!.height).toBe(height);
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(input).toHaveValue(member.me!.username);
  await expect(d.getByRole('listbox')).toHaveCount(0);

  await d.getByRole('button', { name: 'Send invite' }).click();
  await expect(d.getByRole('status')).toHaveText(`Invitation sent to ${member.me!.username}.`);
});

test('Manage room → Invitations: an invite error clears as soon as you type a new name', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const name = `inverr-${uniq()}`;
  await createRoom(o, name, 'Private');
  await detailsPanel(o).getByRole('button', { name: 'Manage room' }).click();
  const d = dialog(o, `Manage room: #${name}`);
  await d.getByRole('tab', { name: 'Invitations' }).click();
  const input = d.getByRole('combobox', { name: 'Invite by username' });

  await input.fill(`nobody_${uniq()}`);
  await d.getByRole('button', { name: 'Send invite' }).click();
  await expect(d.getByRole('alert')).toHaveText('No user with this username');

  await input.pressSequentially('x');
  await expect(d.getByRole('alert')).toHaveCount(0);
});

test('room names in the public catalog are links: joined rooms open, others are joined and opened', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const m = await signIn(member.me!.email, 'password123');
  const name = `pub-${uniq()}`;
  await createRoom(o, name, 'Public');

  await topMenu(m).getByRole('link', { name: 'Public rooms' }).click();
  await m.getByRole('searchbox', { name: 'Search rooms' }).fill(name);
  await m.getByRole('main').getByRole('link', { name: `#${name}`, exact: true }).click();
  await expect(m.getByRole('heading', { level: 2, name: `#${name}` })).toBeVisible();
  await expect(memberPresence(o, member.me!.username)).toHaveAttribute('aria-label', 'online'); // joined

  await topMenu(o).getByRole('link', { name: 'Public rooms' }).click();
  await o.getByRole('searchbox', { name: 'Search rooms' }).fill(name);
  await o.getByRole('main').getByRole('link', { name: `#${name}`, exact: true }).click();
  await expect(o.getByRole('heading', { level: 2, name: `#${name}` })).toBeVisible();
});

test('sidebar search finds public rooms not joined yet and people who are not contacts', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const m = await signIn(member.me!.email, 'password123');
  const name = `found-${uniq()}`;
  await createRoom(o, name, 'Public');

  const results = sidebar(m).getByRole('region', { name: 'Search results' });
  const search = sidebar(m).getByRole('searchbox', { name: 'Search rooms and contacts' });

  // A public room the member has not joined: clicking it joins and opens it.
  await search.fill(name);
  await results.getByRole('list', { name: 'Rooms found' }).getByRole('link', { name: `#${name}` }).click();
  await expect(m.getByRole('heading', { level: 2, name: `#${name}` })).toBeVisible();
  await expect(memberPresence(o, member.me!.username)).toHaveAttribute('aria-label', 'online');

  // A person who is not a contact: send a friend request from the results.
  await search.fill(owner.me!.username);
  const person = results.getByRole('list', { name: 'People found' }).getByRole('listitem').filter({ hasText: owner.me!.username });
  await person.getByRole('button', { name: 'Add friend' }).click();
  await expect(person).toContainText('Requested');

  await search.fill(`nothing-${uniq()}`);
  await expect(results).toContainText('No other rooms or people match');
});

test('create room: pick people up front and they are invited as soon as it exists', async ({ signIn }) => {
  const o = await signIn(owner.me!.email, 'password123');
  const m = await signIn(member.me!.email, 'password123');
  const name = `withppl-${uniq()}`;

  await sidebar(o).getByRole('button', { name: 'Create room' }).click();
  const d = dialog(o, 'Create room');
  await d.getByLabel('Room name').fill(name);
  await d.getByRole('radio', { name: /Private/ }).check();
  const people = d.getByRole('combobox', { name: 'Invite people' });
  await people.fill(owner.me!.username);
  await o.waitForTimeout(400);
  await expect(o.getByRole('option', { name: owner.me!.username })).toHaveCount(0); // never yourself
  await people.fill(member.me!.username.slice(0, -2));
  await expect(o.getByRole('option', { name: member.me!.username })).toBeVisible();
  await people.press('Enter'); // picks the top match, does not submit the form
  await expect(d.getByRole('list', { name: 'People to invite' })).toContainText(member.me!.username);
  await d.getByRole('button', { name: 'Create and invite 1' }).click();
  await expect(o.getByRole('heading', { level: 2, name: `#${name}` })).toBeVisible();

  const invitations = sidebar(m).getByRole('region', { name: 'Invitations' });
  await expect(invitations).toContainText(`#${name} from ${owner.me!.username}`);
  await invitations.getByRole('button', { name: 'Accept' }).click();
  await expect(m.getByRole('heading', { level: 2, name: `#${name}` })).toBeVisible();
});
