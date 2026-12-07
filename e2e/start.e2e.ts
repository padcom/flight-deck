import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

test('starts, and the window reaches the backend', async () => {
  // A packaged app, when there is one to try.
  const packaged = process.env.FLIGHT_DECK_APP
  const app = await electron.launch(packaged === undefined ? { args: [DESKTOP] } : { executablePath: packaged })
  try {
    const window = await app.firstWindow()
    await expect(window).toHaveTitle('Flight Deck')
    await window.locator('[data-command-button="nav.help"]').click()
    await expect(window.getByTestId('backend-info')).toContainText(`on ${process.platform} ${process.arch}`)
  } finally {
    await app.close()
  }
})
