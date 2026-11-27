import { expect, type Browser, type Locator, type Page } from '@playwright/test';

/** Signs in through the form in a fresh browser context (its own cookie jar = its own browser). */
export async function signInAs(browser: Browser, email: string, password: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await signInForm(page, email, password);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  return page;
}

export async function signInForm(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export const topMenu = (page: Page) => page.getByRole('navigation', { name: 'Main' });
export const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Rooms and contacts' });
export const detailsPanel = (page: Page) => page.getByRole('complementary', { name: 'Chat details' });
export const membersPanel = (page: Page) => detailsPanel(page).getByRole('list', { name: 'Members' });
export const composer = (page: Page) => page.getByPlaceholder('Write a message');

/** Opens a chat from the sidebar ("#general", "@bob"). */
export async function openChat(page: Page, label: string) {
  await sidebar(page).getByRole('link', { name: label, exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: label })).toBeVisible();
}

export async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await composer(page).press('Enter');
}

/** The presence badge next to `username` in the open chat's member list. */
export function memberPresence(page: Page, username: string): Locator {
  return membersPanel(page)
    .getByRole('listitem')
    .filter({ hasText: new RegExp(`(^|\\s)${username}(\\s|$)`) })
    .locator('[aria-label]');
}

/** Distance in px between the message list's scroll position and its bottom. */
export function distanceFromBottom(page: Page): Promise<number> {
  return page
    .locator('[data-testid=virtuoso-scroller]')
    .evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
}

/** The presence badge of a friend in the sidebar's contact list. */
export function contactPresence(page: Page, username: string): Locator {
  return sidebar(page).getByRole('list', { name: 'Contacts' }).getByRole('listitem').filter({ hasText: new RegExp(`(^|\\s)${username}(\\s|$)`) }).locator('[aria-label]');
}
