import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { defineConfig } from '@playwright/test'

// The app's windows are not seen, so that they don't take the focus from whoever works on the same computer; FLIGHT_DECK_UNSEEN=0
// shows them.
process.env.FLIGHT_DECK_UNSEEN ??= process.env.CI === undefined ? '1' : '0'

// They look for English words, whatever the computer's language is.
process.env.FLIGHT_DECK_LANGUAGE ??= 'en'

// Nothing is asked as they start (but for the test of that).
process.env.FLIGHT_DECK_FIRST_START ??= '0'

// Settings and logs of their own, never the user's (the workers have the one made first).
process.env.FLIGHT_DECK_PROFILE ??= mkdtempSync(path.join(tmpdir(), 'flight-deck-e2e-'))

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
