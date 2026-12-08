import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { command } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Shows a panel.
 *
 * @param window the window
 * @param name its name
 */
async function show(window: Page, name: string): Promise<void> {
  await command(window, `Show: ${name}`)
  await window.keyboard.press('Enter')
  await expect(window.locator('.dv-active-tab').getByText(name, { exact: true })).toBeVisible()
  await window.screenshot({ path: `${SHOTS}tab-${name}.png` })
}

test('shows every panel of Flight Data with the simulator', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)

    const open = (name: string) => show(window, name)
    await open('Status')
    await expect(window.locator('[data-status="latitude"] dd')).toHaveText(/^52\./u)
    await open('PreFlight')
    await expect(window.locator('[data-check="link"]')).toHaveAttribute('data-standing', 'good')
    await open('Gauges')
    await expect(window.locator('.gauges svg')).toHaveCount(4)
    await open('Tuning')
    await expect(window.getByTestId('live-chart')).toHaveAttribute('data-points', /\d\d/u)
    await window.screenshot({ path: `${SHOTS}tab-Tuning.png` })
    await open('Servo')
    await open('Payload')
    await open('Map')
    await open('Actions')
    await expect(window.locator('[data-command-button="vehicle.speed.ask"]')).toBeVisible()
    await window.locator('.flight-data .map').click({ button: 'right', position: { x: 60, y: 160 } })
    await expect(window.getByRole('menuitem', { name: 'Fly here' })).toBeVisible()
    await window.screenshot({ path: `${SHOTS}map-menu.png` })
  } finally {
    await app.close()
  }
})
