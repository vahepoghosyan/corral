import { registerUsers } from '../support/api';
import { uniq } from '../support/env';
import { files } from '../support/files';
import { expect, test } from '../support/fixtures';
import { membersPanel, openChat, topMenu } from '../support/ui';

/** Profile picture on the account page; everyone sharing a room sees it change live. */

test('set and remove a profile picture; a room mate sees it live', async ({ signIn }) => {
  const [a, b] = await registerUsers('uip', 2);
  const room = await a.json<{ id: string; title: string }>(a.post('/rooms', { name: `faces-${uniq()}`, visibility: 'public' }));
  await b.post(`/rooms/${room.id}/join`);
  const pa = await signIn(a.me!.email, 'password123');
  const pb = await signIn(b.me!.email, 'password123');
  await openChat(pb, `#${room.title}`);
  const aRow = membersPanel(pb).getByRole('listitem').filter({ hasText: a.me!.username });
  await expect(aRow.locator('img')).toHaveCount(0); // initial only

  // The avatar in the top bar leads to the account page.
  await topMenu(pa).getByRole('link', { name: `Your profile: ${a.me!.username}` }).click();
  const section = pa.getByRole('region', { name: 'Profile picture' });
  await section.getByLabel('Profile picture file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: files.png() });
  await expect(section.getByRole('status')).toHaveText('Profile picture updated.');
  await expect(topMenu(pa).locator('img')).toHaveAttribute('src', new RegExp(`/api/users/${a.me!.id}/avatar\\?v=`));

  await expect(aRow.locator('img')).toHaveAttribute('src', new RegExp(`/api/users/${a.me!.id}/avatar`));
  await expect(aRow.locator('img')).toHaveJSProperty('complete', true);

  await section.getByRole('button', { name: 'Remove' }).click();
  await expect(section.getByRole('status')).toHaveText('Profile picture removed.');
  await expect(aRow.locator('img')).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Upload picture' })).toBeVisible();
});
