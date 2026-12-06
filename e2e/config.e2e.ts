import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

// The descriptions of the parameters come from ArduPilot's server when it can be reached: the page works either way (without
// them the fields are plain numbers held to the page's ranges), so the test asks nothing of the network.
test('opens Config, downloads the parameters, writes the GeoFence radius, which the simulator reads back', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('link-state')).toHaveText(/^Connected to the simulator, vehicle \d+$/u)
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await window.locator('[data-command-button="nav.config"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters\./u)
    await window.locator('[data-nav-item="config.geofence"]').click()
    await expect(window.locator('[data-page="config.geofence"]')).toBeVisible()
    const radius = window.locator('[data-param="FENCE_RADIUS"]')
    await expect(radius.locator('input')).toHaveValue('150')
    await radius.locator('input').fill('175')
    await radius.locator('input').press('Enter')
    await expect(radius).toHaveAttribute('data-status', 'draft')
    await window.locator('[data-command-button="params.write"]').click()
    await expect(radius).toHaveAttribute('data-status', 'verified')
    await expect(radius.locator('input')).toHaveValue('175')
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}config-geofence.png` })
  } finally {
    await app.close()
  }
})

// Setup is MP's Initial Setup tree: the Copter is shown its pages (Frame Type, not Heli Setup), the search finds one, and a page
// whose screen has no parameter fields yet says so, naming MP's screen.
test('opens Setup with the Copter\'s pages, finds one by searching, and shows the failsafe page from the palette', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('link-state')).toHaveText(/^Connected to the simulator, vehicle \d+$/u)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters\./u)
    const pages = window.getByTestId('setup-pages')
    await expect(pages.locator('[data-nav-item="setup.mandatory-hardware"]')).toHaveText('Mandatory Hardware')
    await expect(pages.locator('[data-nav-item="setup.heli-setup"]')).toHaveCount(0)
    await pages.locator('input').fill('accel')
    await pages.locator('[data-nav-item="setup.accel-calibration"]').click()
    await expect(window.locator('[data-page="setup.accel-calibration"]')).toContainText('ConfigAccelerometerCalibration')
    await window.locator('[data-command-button="app.palette"]').click()
    await window.keyboard.type('failsafe')
    await window.keyboard.press('Enter')
    const failsafe = window.locator('[data-page="setup.failsafe"]')
    await expect(failsafe.locator('.form-param', { has: window.locator('[data-param="FS_THR_ENABLE"]') }))
      .toContainText('Throttle FailSafe')
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}setup-failsafe.png` })
  } finally {
    await app.close()
  }
})

// Flight Modes is a page Mission Planner builds in code: the six modes of the switch, its channel's pulse live from RC_CHANNELS
// (the simulator's channel 5 at 1000 µs: the first row), and a mode changed, written and read back. Frame Type shows the class
// and type as MP's pictures.
test('opens Flight Modes, sees the switch\'s row lit, changes Flight Mode 1 and writes it, then sees Frame Type', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('link-state')).toHaveText(/^Connected to the simulator, vehicle \d+$/u)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters\./u)
    await window.locator('[data-nav-item="setup.flight-modes"]').click()
    const page = window.locator('[data-page="setup.flight-modes"]')
    await expect(page.getByTestId('current-mode')).toHaveText(/^Current mode: [A-Z_]+$/u)
    await expect(page.getByTestId('mode-pwm')).toHaveText('Channel 5: 1000 µs')
    await expect(page.locator('[data-row="1"]')).toHaveAttribute('data-active', 'true')
    const mode1 = page.locator('[data-param="FLTMODE1"]')
    await mode1.locator('input').click()
    await mode1.getByRole('option', { name: /LOITER/u }).click()
    await expect(mode1).toHaveAttribute('data-status', 'draft')
    await page.locator('[data-command-button="params.write"]').click()
    await expect(mode1).toHaveAttribute('data-status', 'verified')
    await expect(page.locator('[data-param="SIMPLE"]')).toHaveAttribute('data-status', 'vehicle')
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}setup-flight-modes.png` })
    await window.locator('[data-nav-item="setup.frame-type"]').click()
    const frame = window.locator('[data-page="setup.frame-type"]')
    await expect(frame.locator('[data-param="FRAME_CLASS"] [data-value="1"]')).toHaveAttribute('aria-checked', 'true')
    await expect(frame.locator('[data-param="FRAME_TYPE"] [data-value="1"] img')).toBeVisible()
    await window.screenshot({ path: `${SHOTS}setup-frame-type.png` })
  } finally {
    await app.close()
  }
})
