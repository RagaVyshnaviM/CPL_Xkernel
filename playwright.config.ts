import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 1, // the tests share one local database
  // Uses the installed Google Chrome, so there is no separate browser download.
  use: { baseURL: 'http://localhost:5173', channel: 'chrome' },
  webServer: { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: !process.env.CI },
});
