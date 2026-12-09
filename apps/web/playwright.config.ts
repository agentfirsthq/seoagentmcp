import { defineConfig } from '@playwright/test';

const base = process.env.BASE_URL ?? 'http://localhost:5173';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: base,
    // note: locally uses the installed Google Chrome to skip the browser download; CI uses bundled chromium and needs `npx playwright install chromium`.
    channel: process.env.CI ? undefined : 'chrome',
  },
  webServer: {
    command: 'pnpm dev',
    url: base,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
