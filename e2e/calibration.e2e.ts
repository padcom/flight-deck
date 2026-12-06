import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Locator, type Page, _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Runs a dangerous command from the palette and holds its confirmation.
 *
 * @param window the window
 * @param words what is typed in the palette
 */
async function runHeld(window: Page, words: string): Promise<void> {
  await window.locator('[data-command-button="app.palette"]').click()
  await window.keyboard.type(words)
  await window.keyboard.press('Enter')
  const hold = window.locator('.command-confirm [data-answer="yes"]')
  await expect(hold).toBeVisible()
  // The hold ignores a press in its first moments (a press meant for what was under it).
  await window.waitForTimeout(600)
  await hold.hover()
  await window.mouse.down()
  await window.waitForTimeout(1600)
  await window.mouse.up()
  await expect(window.locator('.command-confirm')).toHaveCount(0)
}

/**
 * Connects to the simulator, downloads the parameters on Setup, and disarms the vehicle (the simulated Copter arms by itself,
 * and no calibration runs while armed).
 *
 * @param window the window
 */
async function setupDisarmed(window: Page): Promise<void> {
  await window.locator('[data-command-button="link.connect-sim"]').click()
  await expect(window.getByTestId('link-state')).toHaveText(/^Connected to the simulator, vehicle \d+$/u)
  await window.locator('[data-command-button="nav.setup"]').click()
  await window.locator('[data-command-button="params.download"]').click()
  await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded by file transfer \(MAVLink FTP\)\./u)
  await window.locator('[data-nav-item="setup.accel-calibration"]').click()
  const start = window.locator('[data-command-button="cal.accel.start"]')
  await expect(start).toHaveAttribute('aria-disabled', 'true')
  await runHeld(window, 'Disarm the motors')
  await expect(start).not.toHaveAttribute('aria-disabled')
}

/**
 * Places the vehicle in each of the six positions the simulator asks for: waits for the page to light it, and says it is
 * placed (a screenshot at the third).
 *
 * @param window the window
 * @param page the accelerometer page
 */
async function placeAll(window: Page, page: Locator): Promise<void> {
  const status = page.getByTestId('accel-status')
  for (let position = 1; position <= 6; position++) {
    // eslint-disable-next-line no-await-in-loop -- one position after the other
    await expect(status).toHaveAttribute('data-phase', 'place')
    // eslint-disable-next-line no-await-in-loop -- one position after the other
    await expect(page.locator(`[data-position="${position}"]`)).toHaveAttribute('data-state', 'current')
    // eslint-disable-next-line no-await-in-loop -- one position after the other
    await (position === 3 ? window.screenshot({ path: `${SHOTS}setup-accel-calibration-step.png` }) : Promise.resolve())
    // eslint-disable-next-line no-await-in-loop -- one position after the other
    await page.locator('[data-command-button="cal.accel.next"]').click()
  }
}

/**
 * Looks at the Radio Calibration page (the channels live, named by the channel map; the calibration started and cancelled)
 * and the ESC Calibration page (its fields, and the calibration not asked for).
 *
 * @param window the window
 */
async function seeRadioAndEsc(window: Page): Promise<void> {
  await window.locator('[data-nav-item="setup.radio-calibration"]').click()
  const radio = window.locator('[data-page="setup.radio-calibration"]')
  await expect(radio.locator('[data-channel="3"]')).toContainText('Throttle')
  await expect(radio.locator('[data-channel="3"] [data-testid="radio-pulse"]')).toHaveText('1000 µs')
  await radio.locator('[data-command-button="cal.radio.start"]').click()
  await expect(radio.getByTestId('radio-status')).toHaveAttribute('data-phase', 'recording')
  await window.screenshot({ path: `${SHOTS}setup-radio-calibration.png` })
  await radio.locator('[data-command-button="cal.radio.cancel"]').click()
  await window.locator('[data-nav-item="setup.esc-calibration"]').click()
  const esc = window.locator('[data-page="setup.esc-calibration"]')
  await expect(esc.locator('[data-param="MOT_PWM_MIN"] input')).toHaveValue('1000')
  await expect(esc.getByTestId('esc-status')).toHaveText('Not asked for.')
  await esc.getByTestId('esc-calibration').scrollIntoViewIfNeeded()
  await window.screenshot({ path: `${SHOTS}setup-esc-calibration.png` })
}

// The simulator answers the accelerometer calibration as ArduPilot does: it asks for each of the six positions in turn, and
// says it succeeded after the last; the page lights the position asked for, and Done, next tells the vehicle it is placed.
test('calibrates the accelerometers through the six positions the simulator asks for, to success', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await mkdir(SHOTS, { recursive: true })
    await setupDisarmed(window)
    const page = window.locator('[data-page="setup.accel-calibration"]')
    await page.locator('[data-command-button="cal.accel.start"]').click()
    const status = page.getByTestId('accel-status')
    await placeAll(window, page)
    await expect(status).toHaveAttribute('data-phase', 'success')
    await expect(status).toHaveText('Calibration successful.')
    await expect(page.locator('[data-state="done"]')).toHaveCount(6)
    await window.screenshot({ path: `${SHOTS}setup-accel-calibration.png` })
  } finally {
    await app.close()
  }
})

// The simulator's two compasses calibrate while the page shows their progress, then report; Accept keeps the result, and the
// page asks for the reboot ArduPilot needs. The Radio page shows the channels live with the channel map's names, and ESC
// Calibration its fields with the calibration under them.
test('calibrates the compasses to their reports, accepts them, then sees the radio and ESC pages', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await setupDisarmed(window)
    await window.locator('[data-nav-item="setup.compass-legacy"]').click()
    const page = window.locator('[data-page="setup.compass-legacy"]')
    await page.locator('[data-command-button="cal.compass.start"]').click()
    const status = page.getByTestId('compass-status')
    await expect(status).toHaveAttribute('data-phase', 'running')
    await expect(status).toHaveAttribute('data-phase', 'reported', { timeout: 15_000 })
    await expect(page.locator('[data-report][data-ok="true"]')).toHaveCount(2)
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}setup-compass-reported.png` })
    await page.locator('[data-command-button="cal.compass.accept"]').click()
    await expect(status).toHaveAttribute('data-phase', 'accepted')
    await expect(page.getByTestId('compass-reboot')).toContainText('Reboot the vehicle to use the new calibration.')
    await window.screenshot({ path: `${SHOTS}setup-compass-accepted.png` })

    await seeRadioAndEsc(window)
  } finally {
    await app.close()
  }
})
