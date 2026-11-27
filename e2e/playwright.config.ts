import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the running compose stack:
 *   docker compose up --build -d   (optionally --scale app=3)
 *   npm run e2e
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  // Tests share the seeded demo users (and their sessions), so they run one at a time.
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: process.env.CI ? [['list'], ['github']] : [['list'], ['html', { open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
