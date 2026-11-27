import type { BrowserContext, Locator, Page } from '@playwright/test';
import type { MeDto } from '@corral/shared';
import { ApiClient } from '../support/api';
import { resetRateLimits } from '../support/limits';

/**
 * Shared staging for the demo video and the screenshot set.
 * Nothing here wipes data: every run registers its own cast (maya, leo, sam… with a numeric
 * suffix once a name is taken), so it works on top of whatever the stack already holds.
 */

export const PASSWORD = 'password123';

export interface Person {
  api: ApiClient;
  me: MeDto;
  email: string;
}

/** One free suffix for the whole cast, so names stay paired ("maya", "leo" or "maya2", "leo2"). */
export async function cast<const N extends readonly string[]>(names: N): Promise<{ [K in N[number]]: Person }> {
  resetRateLimits();
  for (let n = 0; n < 50; n++) {
    const suffix = n === 0 ? '' : String(n + 1);
    const out: Record<string, Person> = {};
    let taken = false;
    for (const name of names) {
      const api = await ApiClient.create(`demo-${name}`);
      const email = `${name}${suffix}.demo@example.com`;
      const res = await api.post('/auth/register', { email, username: `${name}${suffix}`, password: PASSWORD });
      if (res.status() === 409) {
        taken = true;
        break;
      }
      if (!res.ok()) throw new Error(`register ${name}${suffix}: ${res.status()} ${await res.text()}`);
      out[name] = { api, me: (await res.json()) as MeDto, email };
    }
    if (!taken) return out as { [K in N[number]]: Person };
  }
  throw new Error('no free demo names');
}

/** A visible cursor and click ripple: Playwright videos do not draw the real pointer. */
export async function withCursor(ctx: BrowserContext) {
  await ctx.addInitScript(() => {
    const install = () => {
      if (document.getElementById('demo-cursor')) return;
      const style = document.createElement('style');
      style.textContent = `
        #demo-cursor{position:fixed;z-index:2147483647;left:0;top:0;width:22px;height:22px;pointer-events:none;
          transform:translate(-4px,-2px);transition:transform .02s}
        .demo-ripple{position:fixed;z-index:2147483646;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;
          border:3px solid #f0c02f;pointer-events:none;animation:demo-ripple .5s ease-out forwards}
        @keyframes demo-ripple{from{transform:scale(.3);opacity:1}to{transform:scale(1.2);opacity:0}}`;
      document.head.appendChild(style);
      const c = document.createElement('div');
      c.id = 'demo-cursor';
      c.innerHTML =
        '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 9-6.5 1.5L8 19z" fill="#1d2524" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      document.body.appendChild(c);
      addEventListener('mousemove', (e) => (c.style.left = `${e.clientX}px`, c.style.top = `${e.clientY}px`), true);
      addEventListener(
        'mousedown',
        (e) => {
          const r = document.createElement('div');
          r.className = 'demo-ripple';
          r.style.left = `${e.clientX}px`;
          r.style.top = `${e.clientY}px`;
          document.body.appendChild(r);
          setTimeout(() => r.remove(), 600);
        },
        true,
      );
    };
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', install);
    else install();
  });
}

/** Glides the cursor to the element, then clicks it. */
export async function click(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await page.waitForTimeout(120);
  await target.click();
  await page.waitForTimeout(250);
}

export async function hover(page: Page, target: Locator) {
  const box = await target.boundingBox();
  if (box) await page.mouse.move(box.x + box.width * 0.6, box.y + Math.min(box.height / 2, 14), { steps: 14 });
  await target.hover();
  await page.waitForTimeout(250);
}

/** Types like a person. */
export async function type(page: Page, target: Locator, text: string, delay = 38) {
  await click(page, target);
  await target.pressSequentially(text, { delay });
}

export async function signIn(page: Page, email: string, slow = true) {
  await page.goto('/login');
  if (slow) {
    await type(page, page.getByLabel('Email'), email, 30);
    await type(page, page.getByLabel('Password', { exact: true }), PASSWORD, 30);
    await click(page, page.getByRole('button', { name: 'Sign in' }));
  } else {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
  }
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
}

export const composer = (page: Page) => page.getByRole('form', { name: 'Message' }).getByRole('textbox').last();
export const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Rooms and contacts' });
export const details = (page: Page) => page.getByRole('complementary', { name: 'Chat details' });
export const topMenu = (page: Page) => page.getByRole('navigation', { name: 'Main' });

/** A small chart rendered by the browser itself, to attach as a real image. */
export async function chartPng(page: Page): Promise<Buffer> {
  const ctx = page.context();
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 480, height: 300 });
  await p.setContent(`<body style="margin:0;background:#f6f8f7;font:600 15px system-ui;color:#1d2524">
    <div style="padding:18px 22px"><div style="font:700 18px system-ui;letter-spacing:.02em">Launch burn-down</div>
    <svg width="436" height="220" viewBox="0 0 436 220"><g stroke="#c3ccc9">${[0, 1, 2, 3, 4].map((i) => `<line x1="30" x2="430" y1="${20 + i * 45}" y2="${20 + i * 45}"/>`).join('')}</g>
    <polyline fill="none" stroke="#93a09c" stroke-width="2" stroke-dasharray="6 5" points="30,20 430,200"/>
    <polyline fill="none" stroke="#26302f" stroke-width="4" stroke-linejoin="round" points="30,20 90,40 150,52 210,95 270,110 330,150 390,170"/>
    <circle cx="390" cy="170" r="8" fill="#f0c02f" stroke="#26302f" stroke-width="3"/></svg></div></body>`);
  const png = await p.screenshot();
  await p.close();
  return png;
}
