import { defineConfig } from '@playwright/test'

// End-to-end tests drive the built desktop app (pnpm build first) through Playwright's Electron support.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  // One window at a time: another's that opens takes the focus, which ends a hold or a drag.
  workers: 1,
  retries: process.env.CI === undefined ? 0 : 1,
  reporter: process.env.CI === undefined ? 'list' : [['list'], ['github']],
})
