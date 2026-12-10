import { defineConfig } from '@playwright/test';

/**
 * Playwright configuration for Electron E2E verification of OneChatApp.
 * Runs serially to avoid Electron single-instance lock contention on Windows.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
});
