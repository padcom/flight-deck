import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

test('connects to the simulator by its command, and Flight Data shows the mode and the position', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await expect(window.getByTestId('link-state')).toHaveText('Not connected')
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('link-state')).toHaveText(/^Connected to the simulator, vehicle \d+$/u)
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    // (the map has gone to where the vehicle says it is)
    await expect(window.locator('.flight-data .map')).toHaveAttribute('data-lat', /^52\.\d{5}$/u)
    await expect(window.locator('.flight-data .map')).toHaveAttribute('data-lon', /^21\.\d{5}$/u)
  } finally {
    await app.close()
  }
})

test('sets a flight mode from the palette', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await window.keyboard.press('Control+K')
    await window.getByRole('combobox').fill('flight mode: guided')
    await window.keyboard.press('Enter')
    await expect(window.getByTestId('hud-mode')).toHaveText('GUIDED')
  } finally {
    await app.close()
  }
})
