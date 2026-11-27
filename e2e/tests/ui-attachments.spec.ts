import type { Page } from '@playwright/test';
import { LIMITS } from '@corral/shared';
import { registerUsers, type ApiClient } from '../support/api';
import { uniq } from '../support/env';
import { files } from '../support/files';
import { expect, test } from '../support/fixtures';
import { resetRateLimits } from '../support/limits';
import { composer, distanceFromBottom, openChat, signInForm, topMenu } from '../support/ui';

/** Attachments (2.6) and account deletion (2.1.5) through the UI. */

let a: ApiClient, b: ApiClient;
let roomName: string;

test.beforeEach(async () => {
  resetRateLimits();
  [a, b] = await registerUsers('uia', 2);
  roomName = `share-${uniq()}`;
  const room = await a.json<{ id: string }>(a.post('/rooms', { name: roomName, visibility: 'public' }));
  await b.post(`/rooms/${room.id}/join`);
});

const pendingList = (p: Page) => p.getByRole('list', { name: 'Attachments to send' });

test('attach an image and a file with a comment; the other user sees the thumbnail and downloads the file', async ({ signIn }) => {
  const pa = await signIn(a.me!.email, 'password123');
  const pb = await signIn(b.me!.email, 'password123');
  await openChat(pa, `#${roomName}`);
  await openChat(pb, `#${roomName}`);

  await pa.getByLabel('Attach files').setInputFiles([
    { name: 'pixel.png', mimeType: 'image/png', buffer: files.png() },
    { name: 'spec-v3.txt', mimeType: 'text/plain', buffer: files.text('the spec') },
  ]);
  await expect(pendingList(pa).getByRole('listitem')).toHaveCount(2);
  await pa.getByLabel('Comment for spec-v3.txt').fill('latest requirements');
  await composer(pa).fill('see attached');
  await pa.getByRole('button', { name: 'Send' }).click();
  await expect(pendingList(pa)).toHaveCount(0);

  const row = pb.locator('[data-index]').filter({ hasText: 'see attached' });
  const img = row.getByRole('img', { name: 'pixel.png' });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(1);
  await expect(row).toContainText('spec-v3.txt');
  await expect(row).toContainText('comment: latest requirements');
  await expect.poll(() => distanceFromBottom(pb)).toBeLessThan(5);

  const download = pb.waitForEvent('download');
  await row.getByRole('link', { name: 'spec-v3.txt' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('spec-v3.txt');
});

test('pasting an image attaches it; files over the limit are refused before uploading', async ({ signIn }) => {
  const pa = await signIn(a.me!.email, 'password123');
  const pb = await signIn(b.me!.email, 'password123');
  await openChat(pa, `#${roomName}`);
  await openChat(pb, `#${roomName}`);

  // Paste a screenshot into the message box.
  await composer(pa).focus();
  await composer(pa).evaluate((el, bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [...files.png()]);
  await expect(pendingList(pa)).toContainText('image.png');
  await expect(pa.getByRole('button', { name: 'Send' })).toBeEnabled();
  await composer(pa).press('Enter');
  await expect(pb.getByRole('img', { name: 'image.png' })).toBeVisible();

  await pa.getByLabel('Attach files').setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: files.bigPng(LIMITS.IMAGE_MAX_BYTES + 1) });
  await expect(pendingList(pa).getByRole('alert')).toHaveText('Images are limited to 3 MB');
  await expect(pa.getByRole('button', { name: 'Send' })).toBeDisabled();
  await pendingList(pa).getByRole('button', { name: 'Remove huge.png' }).click();
  await expect(pendingList(pa)).toHaveCount(0);
});

test('delete account from the account page', async ({ page }) => {
  await page.goto('/login');
  await signInForm(page, a.me!.email, 'password123');
  await topMenu(page).getByRole('link', { name: 'Sessions' }).click();
  await page.getByRole('button', { name: 'Delete account…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete account' });
  await dialog.getByLabel('Password').fill('wrong');
  await dialog.getByRole('button', { name: 'Delete my account' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Password is incorrect');
  await dialog.getByLabel('Password').fill('password123');
  await dialog.getByRole('button', { name: 'Delete my account' }).click();

  await expect(page).toHaveURL(/\/login$/);
  await signInForm(page, a.me!.email, 'password123');
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
});
