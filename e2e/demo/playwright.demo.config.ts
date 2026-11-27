import { defineConfig, devices } from '@playwright/test';

/** Product screenshots and the demo video (not tests): `npm run screenshots`, `npm run demo:reel`. */
export default defineConfig({
  testDir: '.',
  testMatch: /(screenshots|reel)\.spec\.ts/,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: '../demo-output/results',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
  },
});
