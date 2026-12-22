import { defineConfig, devices } from '@playwright/test';

/**
 * Without PLAYWRIGHT_BASE_URL the site runs on top of a small made-up API, which
 * is what CI does. With it, e2e/live.spec.ts walks through a real installation.
 */
const live = process.env.PLAYWRIGHT_BASE_URL;
const PORT = 43100;
const NEXT_PORT = 43101;

export default defineConfig({
  testDir: './e2e',
  testMatch: live ? 'live.spec.ts' : 'site.spec.ts',
  timeout: live ? 120_000 : 30_000,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: live ?? `http://localhost:${PORT}`,
    ignoreHTTPSErrors: true,
    locale: 'ro-RO',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: live
    ? [{ name: 'live', use: devices['Desktop Chrome'] }]
    : [
        { name: 'desktop', use: devices['Desktop Chrome'] },
        { name: 'phone', use: devices['Pixel 7'] },
      ],
  webServer: live
    ? undefined
    : [
        { command: `node e2e/api.mjs ${PORT} ${NEXT_PORT}`, port: PORT },
        {
          command: `npm run start -- --port ${NEXT_PORT}`,
          port: NEXT_PORT,
          env: { API_URL: `http://localhost:${PORT}`, NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}` },
        },
      ],
});
