import { expect, test } from '../support/fixtures';
import { registerUsers } from '../support/api';
import { demo } from '../support/env';
import { topMenu } from '../support/ui';

/** Active sessions screen (2.2.4). */

test('signing out other sessions sends those browsers to the sign-in page', async ({ signIn }) => {
  const here = await signIn(demo('dave').email, demo('dave').password);
  const elsewhere = await signIn(demo('dave').email, demo('dave').password);

  await topMenu(here).getByRole('link', { name: 'Sessions' }).click();
  await expect(here.getByRole('heading', { name: 'Active sessions' })).toBeVisible();
  await expect(here.getByRole('row').filter({ hasText: 'this browser' })).toHaveCount(1);

  await here.getByRole('button', { name: 'Sign out all other sessions' }).click();
  await expect(elsewhere).toHaveURL(/\/login$/);
  await expect(here.getByRole('row')).toHaveCount(2); // header + this browser
  await topMenu(here).getByRole('link', { name: 'Chat' }).click();
  await expect(here.getByRole('heading', { level: 2 }).first()).toBeVisible();
});

test('password change on the account page signs out the other browser', async ({ signIn, page: here }) => {
  const id = Date.now().toString(36);
  await here.goto('/register');
  await here.getByLabel('Email').fill(`acct-${id}@example.com`);
  await here.getByLabel('Username').fill(`acct_${id}`);
  await here.getByLabel('Password', { exact: true }).fill('password123');
  await here.getByLabel('Repeat password').fill('password123');
  await here.getByRole('button', { name: 'Register' }).click();
  const elsewhere = await signIn(`acct-${id}@example.com`, 'password123');

  await topMenu(here).getByRole('link', { name: 'Sessions' }).click();
  await here.getByLabel('Current password').fill('password123');
  await here.getByLabel('New password', { exact: true }).fill('changed12345');
  await here.getByLabel('Repeat new password').fill('changed12345');
  await here.getByRole('button', { name: 'Change password' }).click();
  await expect(here.getByRole('status')).toHaveText('Password changed. Other sessions were signed out.');
  await expect(elsewhere).toHaveURL(/\/login$/);
});

test('sessions list the browser by name, not the raw User-Agent', async ({ browser }) => {
  const [u] = await registerUsers('uiua', 1);
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(u.me!.email);
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await topMenu(page).getByRole('link', { name: 'Sessions' }).click();
  const row = page.getByRole('row').filter({ hasText: 'this browser' });
  await expect(row).toContainText('Firefox 133 on Windows');
  await expect(row).not.toContainText('Mozilla');
  await ctx.close();
});
