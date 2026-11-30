import { expect, test } from '@playwright/test';
import { resetLinkFrom, waitForMail } from '../support/api';
import { demo, uniq } from '../support/env';
import { signInForm, topMenu } from '../support/ui';

/** Sign-up, sign-in, sign-out and password reset through the real forms (2.1). */

test('signed-out visitors are sent to the sign-in page', async ({ page }) => {
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in to Corral' })).toBeVisible();
});

test('header [Sign in] [Register] switch between the two forms (Appendix B)', async ({ page }) => {
  await page.goto('/login');
  const header = page.getByRole('navigation', { name: 'Account' });
  await expect(header.getByRole('link', { name: 'Sign in' })).toHaveAttribute('aria-current', 'page');

  await header.getByRole('link', { name: 'Register' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Register' })).toHaveAttribute('aria-current', 'page');

  await header.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in to Corral' })).toBeVisible();
});

test('wrong password shows an error and stays on the form', async ({ page }) => {
  await page.goto('/login');
  await signInForm(page, demo('alice').email, 'not-the-password');
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
  await expect(page).toHaveURL(/\/login$/);
});

test('register → lands in the app → sign out → sign back in', async ({ page }) => {
  const id = uniq();
  const email = `ui-${id}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Username').fill(`ui_${id}`);
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByLabel('Repeat password').fill('password123');
  await page.getByRole('button', { name: 'Register' }).click();

  await expect(page).toHaveURL('/');
  await expect(topMenu(page)).toContainText(`ui_${id}`);
  await expect(page.getByText('You are not in any room yet')).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);

  await signInForm(page, email, 'password123');
  await expect(topMenu(page)).toContainText(`ui_${id}`);
});

test('mismatched passwords are caught before submitting', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Email').fill(`mm-${uniq()}@example.com`);
  await page.getByLabel('Username').fill(`mm_${uniq()}`);
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByLabel('Repeat password').fill('password124');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('alert')).toHaveText('Passwords do not match');
});

test('forgot password → email link → new password → sign in', async ({ page }) => {
  const id = uniq();
  const email = `reset-${id}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Username').fill(`reset_${id}`);
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByLabel('Repeat password').fill('password123');
  await page.getByRole('button', { name: 'Register' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();

  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText('we sent a link')).toBeVisible();

  const link = new URL(resetLinkFrom(await waitForMail(email)));
  await page.goto(link.pathname + link.search);
  await page.getByLabel('New password').fill('brandnew123');
  await page.getByLabel('Repeat password').fill('brandnew123');
  await page.getByRole('button', { name: 'Set password' }).click();
  await expect(page.getByText('every session was signed out')).toBeVisible();

  await page.getByRole('button', { name: 'Sign in' }).click();
  await signInForm(page, email, 'password123');
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
  await signInForm(page, email, 'brandnew123');
  await expect(topMenu(page)).toContainText(`reset_${id}`);
});
