import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { linkIs } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Opens a Setup page.
 *
 * @param window the window
 * @param page the page
 */
async function open(window: Page, page: string): Promise<void> {
  await window.locator(`[data-nav-item="setup.${page}"]`).click()
  await expect(window.locator(`[data-page="setup.${page}"]`)).toBeVisible()
  await window.screenshot({ path: `${SHOTS}setup-${page}.png` })
}

/** The pages of the tools. */
const TOOLS = [
  'rtk-gps-inject',
  'compass-motor-calib',
  'bluetooth-setup',
  'terminal',
  'dronecan',
  'cubeid-update',
  'px4flow',
  'antenna-tracker-ui',
  'esp8266-setup',
]

/**
 * Looks at the pages that are made of parameters, and writes one.
 *
 * @param window the window, the parameters downloaded
 */
async function parameterPages(window: Page): Promise<void> {
  await open(window, 'servo-output')
  await expect(window.locator('[data-table="servo"] tbody tr')).toHaveCount(4)
  const min = window.locator('[data-param="SERVO2_MIN"]')
  await min.locator('input').fill('1100')
  await min.locator('input').press('Enter')
  await window.locator('[data-page] [data-command-button="params.write"]').click()
  await expect(min).toHaveAttribute('data-status', 'verified')
  await open(window, 'serial-ports')
  await expect(window.locator('[data-param="SERIAL2_PROTOCOL"]')).toBeVisible()
  await open(window, 'hw-id')
  await expect(window.locator('[data-device="COMPASS_DEV_ID"]')).toContainText('IST8310')
  await open(window, 'initial-tune-parameters')
  await window.locator('[data-command-button="params.initialTune"]').click()
  await expect(window.locator('[data-param="INS_GYRO_FILTER"]')).toHaveAttribute('data-status', 'draft')
  await open(window, 'battery-monitor')
  await expect(window.locator('[data-param="BATT_CAPACITY"]').first()).toBeVisible()
  await open(window, 'sik-radio')
  await expect(window.locator('[data-page] [data-command-button="sik.load"]')).toBeVisible()

  for (const page of TOOLS) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await open(window, page)
  }
  await open(window, 'optional-hardware')
  await window.locator('[data-child="setup.motor-test"]').click()
}

// The Setup pages that were the last to come: tables and groups of parameters, the sensors, the initial tune, the motor test and
// Install Firmware (nothing is asked of the network: that takes a press of Find firmware).
test('opens the Setup pages, writes a servo\'s limit, and sees the motor test', async () => {
  await mkdir(SHOTS, { recursive: true })
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-nav-item="setup.install-firmware"]').click()
    await expect(window.locator('[data-command-button="firmware.find"]')).toBeVisible()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded by file transfer \(MAVLink FTP\)\./u)
    await parameterPages(window)
    await expect(window.locator('[data-motor]')).toHaveCount(4)
    await window.screenshot({ path: `${SHOTS}setup-motor-test.png` })
  } finally {
    await app.close()
  }
})

/**
 * Looks at the vehicle's files.
 *
 * @param window the window, on Config
 */
async function files(window: Page): Promise<void> {
  await window.locator('[data-nav-item="config.mavftp"]').click()
  await window.locator('[data-file="APM"]').dblclick()
  await window.locator('[data-file="scripts"]').dblclick()
  await expect(window.locator('[data-folder="/APM/scripts"]')).toHaveAttribute('aria-selected', 'true')
  await window.locator('[data-file="hello.lua"]').click({ button: 'right' })
  await expect(window.getByRole('menuitem', { name: 'Download' })).toBeEnabled()
  await window.screenshot({ path: `${SHOTS}config-mavftp.png` })
}

/**
 * Puts the pointer on a thing of the OSD's picture: it is marked in the list, and only it.
 *
 * @param window the window, on the OSD's page
 * @param id the thing
 */
async function pointAt(window: Page, id: string): Promise<void> {
  await window.locator(`[data-osd-item="${id}"]`).hover({ position: { x: 5, y: 5 } })
  await expect(window.locator(`[data-osd-row="${id}"]`)).toHaveClass(/pointed/u)
  await expect(window.locator('[data-osd-row].pointed')).toHaveCount(1)
}

// The onboard OSD's editor: a thing is dragged, and moved with a key, and its place is written.
test('lays out an OSD screen', async () => {
  await mkdir(SHOTS, { recursive: true })
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
    await window.locator('[data-command-button="nav.config"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await window.locator('[data-nav-item="config.onboard-osd"]').click()
    const thing = window.locator('[data-osd-item="BAT_VOLT"]')
    await expect(thing).toHaveAccessibleName('BAT_VOLT, column 24, row 1')
    await pointAt(window, 'BAT_VOLT')
    const box = (await thing.boundingBox())!
    await window.mouse.down()
    await window.mouse.move(box.x + 5 - 100, box.y + 5 + 60, { steps: 5 })
    await window.mouse.up()
    await expect(thing).toHaveAccessibleName('BAT_VOLT, column 19, row 3')
    await thing.press('ArrowLeft')
    await expect(thing).toHaveAccessibleName('BAT_VOLT, column 18, row 3')
    await window.locator('[data-osd-show="SATS"]').click()
    await expect(window.locator('[data-osd-item="SATS"]')).toBeVisible()
    await window.screenshot({ path: `${SHOTS}config-osd.png` })
    await window.locator('[data-page] [data-command-button="params.write"]').first().click()
    await expect(window.locator('[data-osd-item].draft')).toHaveCount(0)
    await expect(thing).toHaveAccessibleName('BAT_VOLT, column 18, row 3')
    await files(window)
  } finally {
    await app.close()
  }
})
