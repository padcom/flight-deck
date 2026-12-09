import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test } from '@playwright/test'
import { linkIs } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

test('connects to the simulator by its command, and Flight Data shows the mode and the position', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await linkIs(window, 'Not connected')
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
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
    await window.locator('dialog').getByRole('combobox').fill('flight mode: guided')
    await window.keyboard.press('Enter')
    await expect(window.getByTestId('hud-mode')).toHaveText('GUIDED')
  } finally {
    await app.close()
  }
})

test('the map has a legend of what is drawn, which folds away and can be turned off', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-legend-'))
  const launch = () => electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    const legend = window.getByTestId('map-legend')
    await expect(legend.locator('[data-legend="heading"]')).toContainText('Heading')
    await legend.getByRole('button').click()
    await expect(legend.locator('[data-legend]')).toHaveCount(0)
    await window.evaluate(() => localStorage.setItem('flight-deck:preference.legend', 'false'))
  } finally {
    await app.close()
  }
  const again = await launch()
  try {
    const window = await again.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.locator('[data-direction="heading"]')).toHaveCount(1)
    await expect(window.getByTestId('map-legend')).toHaveCount(0)
  } finally {
    await again.close()
  }
})
