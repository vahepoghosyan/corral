import { test as base, type Page } from '@playwright/test';
import { signInAs } from './ui';

/**
 * `signIn(email, password)` opens a separate browser (its own context = its own cookie jar)
 * and signs in through the form. Every browser opened this way is closed after the test,
 * so open tabs from one test never act on the next (e.g. marking messages read).
 */
export const test = base.extend<{ signIn: (email: string, password: string) => Promise<Page> }>({
  signIn: async ({ browser }, use) => {
    const pages: Page[] = [];
    await use(async (email, password) => {
      const page = await signInAs(browser, email, password);
      pages.push(page);
      return page;
    });
    await Promise.all(pages.map((p) => p.context().close().catch(() => undefined)));
  },
});

export { expect } from '@playwright/test';
