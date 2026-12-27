import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type ElectronApplication, type Locator, type Page, _electron as electron, expect, test } from '@playwright/test'
import { choose, command, linkIs } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

// The descriptions of the parameters come from ArduPilot's server when it can be reached: the page works either way (without
// them the fields are plain numbers held to the page's ranges), so the test asks nothing of the network.
test('opens Config, downloads the parameters, writes the GeoFence radius, which the simulator reads back', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await window.locator('[data-command-button="nav.config"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded by file transfer \(MAVLink FTP\)\./u)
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
    await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded by file transfer \(MAVLink FTP\)\./u)
    const first = window.locator('[data-page="setup.first-use"]')
    await expect(first.locator('[data-step="frame"]')).toHaveAttribute('data-status', 'done')
    await expect(first.locator('[data-step="spin"]')).toHaveAttribute('data-status', 'check')
    await window.screenshot({ path: 'test-results/screenshots/first-use.png' })
    await first.locator('[data-step="frame"] [data-command-button="nav.page"]').click()
    await expect(window.locator('[data-page="setup.frame-type"]')).toBeVisible()
    const pages = window.getByTestId('setup-pages')
    await expect(pages.locator('[data-nav-item="setup.mandatory-hardware"]')).toHaveText('Mandatory Hardware')
    await expect(pages.locator('[data-nav-item="setup.heli-setup"]')).toHaveCount(0)
    await pages.locator('input').fill('sik')
    await pages.locator('[data-nav-item="setup.sik-radio"]').click()
    await expect(window.locator('[data-page="setup.sik-radio"]')).toContainText('telemetry radio')
    await command(window, 'failsafe')
    await window.keyboard.press('Enter')
    const failsafe = window.locator('[data-page="setup.failsafe"]')
    await expect(failsafe.locator('.field', { has: window.locator('[data-param="FS_THR_ENABLE"]') }))
      .toContainText('Throttle FailSafe')
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}setup-failsafe.png` })
  } finally {
    await app.close()
  }
})

// A few letters of a name find a parameter, in the palette and in the list's own search.
test('finds FENCE_RADIUS by "fencrad" in the palette and in the list, and lists it first once used', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await window.locator('[data-command-button="nav.config"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded/u)
    await window.locator('[data-nav-item="config.full-parameter-list"]').click()
    const search = window.locator('.param-search input')
    await search.fill('fencrad')
    const row = window.locator('tr.selected')
    await expect(row).toContainText('FENCE_RADIUS')
    await search.fill('rtl')
    await command(window, 'fencrad')
    await expect(window.locator('.palette-row').first()).toContainText('FENCE_RADIUS')
    await window.keyboard.press('Enter')
    await expect(row).toContainText('FENCE_RADIUS')
    await expect(search).toHaveValue('')
    await window.keyboard.press('Control+K')
    await expect(window.locator('.palette-row').first()).toContainText('FENCE_RADIUS')
  } finally {
    await app.close()
  }
})

/**
 * Sees that Simple is as the vehicle has it, puts the mode switch on channel 6, on the Flight Modes page, and writes it.
 *
 * @param page the page
 */
async function changeModeChannel(page: Locator): Promise<void> {
  await expect(page.locator('[data-param="SIMPLE"]')).toHaveAttribute('data-status', 'vehicle')
  const channel = page.locator('[data-param="FLTMODE_CH"]')
  await channel.locator('input').click()
  await channel.getByRole('option', { name: /Channel 6$/u }).click()
  await expect(channel).toHaveAttribute('data-status', 'draft')
  await page.locator('[data-command-button="params.write"]').click()
  await expect(channel).toHaveAttribute('data-status', 'verified')
  await expect(page.getByTestId('mode-pwm')).toHaveText(/^Channel 6: /u)
}

// Flight Modes is a page Mission Planner builds in code: the six modes of the switch, its channel's pulse live from RC_CHANNELS
// (the simulator's channel 5 at 1000 µs: the first row), and a mode changed, written and read back. Frame Type shows the class
// and type as MP's pictures.
test('opens Flight Modes, sees the switch\'s row lit, changes Flight Mode 1 and writes it, then sees Frame Type', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded by file transfer \(MAVLink FTP\)\./u)
    await window.locator('[data-nav-item="setup.flight-modes"]').click()
    const page = window.locator('[data-page="setup.flight-modes"]')
    await expect(page.getByTestId('current-mode')).toHaveText(/^Current mode: [A-Z_]+$/u)
    await expect(page.getByTestId('mode-pwm')).toHaveText('Channel 5: 1000 µs')
    await expect(page.locator('[data-row="1"]')).toHaveAttribute('data-active', 'true')
    const mode1 = page.locator('[data-param="FLTMODE1"]')
    await mode1.locator('input').click()
    await mode1.getByRole('option', { name: /LOITER/iu }).click()
    await expect(mode1).toHaveAttribute('data-status', 'draft')
    await page.locator('[data-command-button="params.write"]').click()
    await expect(mode1).toHaveAttribute('data-status', 'verified')
    await changeModeChannel(page)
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

/**
 * Gives a channel the action 9 (the camera's shutter), on the Channel Actions page.
 *
 * @param page the page
 * @param channel the channel
 */
async function giveAction(page: Locator, channel: number): Promise<void> {
  const input = page.locator(`[data-param="RC${channel}_OPTION"] input`)
  await input.fill('9')
  await input.press('Enter')
}

// Channel Actions, Flight Deck's own page: the channel of the flight modes says so, an action is chosen and written, and the same
// one on a second channel is warned of.
test('opens Channel Actions, gives channel 7 an action, and is warned of the same one on channel 8', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded/u)
    await window.locator('[data-nav-item="setup.channel-actions"]').click()
    const page = window.locator('[data-page="setup.channel-actions"]')
    await expect(page.locator('[data-channel="1"]')).toContainText('Roll')
    await expect(page.locator('[data-channel="5"]')).toContainText('Flight Modes')
    await expect(page.locator('[data-channel="7"]')).toHaveAttribute('data-at', /low|middle|high/u)

    await giveAction(page, 7)
    await giveAction(page, 8)
    await expect(page.getByTestId('channel-warnings')).toContainText('Channels 7, 8 have the same action')
    await page.locator('[data-command-button="params.write"]').click()
    await expect(page.locator('[data-param="RC7_OPTION"]')).toHaveAttribute('data-status', 'verified')
    const boxes = await Promise.all((await page.locator('tbody tr').all()).map(row => row.boundingBox()))
    expect(new Set(boxes.map(box => Math.round(box?.height ?? 0))).size).toBe(1)
    await window.screenshot({ path: `${SHOTS}setup-channel-actions.png` })
  } finally {
    await app.close()
  }
})

/**
 * Makes the app save its downloads in a folder, without the Save dialog (Electron shows one for a download by default).
 *
 * @param app the app
 * @param folder the folder
 */
async function downloadsTo(app: ElectronApplication, folder: string): Promise<void> {
  await app.evaluate(({ session }, into) => {
    session.defaultSession.on('will-download', (_event, item) => item.setSavePath(`${into}/${item.getFilename()}`))
  }, folder)
}

/**
 * The text of the one file in a folder, once it is there.
 *
 * @param folder the folder
 * @returns its name and its text
 */
async function savedFile(folder: string): Promise<{ name: string, text: string }> {
  await expect.poll(async () => (await readdir(folder)).filter(name => !name.endsWith('.crdownload')).length).toBe(1)
  const [name] = await readdir(folder)

  return { name: name!, text: await readFile(path.join(folder, name!), 'utf8') }
}

/**
 * Connects to the simulator, downloads the parameters and opens the Full Parameter List.
 *
 * @param window the app's window
 * @returns the page
 */
async function openFullList(window: Page): Promise<Locator> {
  await window.locator('[data-command-button="link.connect-sim"]').click()
  await linkIs(window, /^Connected to the simulator, vehicle \d+$/u)
  await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
  await window.locator('[data-command-button="nav.config"]').click()
  await window.locator('[data-command-button="params.download"]').first().click()
  await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded by file transfer \(MAVLink FTP\)\./u)
  await window.locator('[data-nav-item="config.full-parameter-list"]').click()

  return window.locator('[data-page="config.full-parameter-list"]')
}

/**
 * Writes the drafts with the button of the changes to write, and sees the radius read back.
 *
 * @param page the page
 * @param value the radius it reads back
 */
async function writeRadius(page: Locator, value: string): Promise<void> {
  const radius = page.locator('.detail [data-param="FENCE_RADIUS"]')
  await expect(radius).toHaveAttribute('data-status', 'draft')
  await page.locator('.write-staged').click()
  await expect(radius).toHaveAttribute('data-status', 'verified')
  await expect(radius.locator('input')).toHaveValue(value)
  await expect(page.locator('tr[data-id="FENCE_RADIUS"] .num')).toHaveText(value)
}

/**
 * Opens the files' menu and presses one of its buttons.
 *
 * @param page the page
 * @param button the button's class
 */
async function fileMenu(page: Locator, button: string): Promise<void> {
  await page.locator('.param-files .trigger').click()
  await page.locator(`.param-files .${button}`).click()
}

/**
 * Loads a parameter file through the file dialog, ticks every change and writes the radius.
 *
 * @param window the app's window
 * @param page the page
 * @param file the file
 */
async function loadRadius(window: Page, page: Locator, file: string): Promise<void> {
  const chooser = window.waitForEvent('filechooser')
  await fileMenu(page, 'load-file')
  await (await chooser).setFiles(file)
  const review = page.locator('.params > .review')
  await expect(review.locator('tr[data-id="FENCE_RADIUS"]')).toContainText('190')
  await review.locator('[data-pick-all]').check()
  await expect(review.locator('[data-pick="FENCE_RADIUS"]')).toBeChecked()
  await window.screenshot({ path: `${SHOTS}load-select-all.png` })
  await review.locator('.apply').click()
  await writeRadius(page, '190')
}

// The Full Parameter List (MP's ConfigRawParams): the search finds the fence's parameters, the radius is edited and written
// (read back verified), the parameters are saved to a file (a download, saved where the test says instead of asking), and the
// file, changed, is loaded back: its change reviewed, ticked, and written.
test('finds FENCE_RADIUS in the Full Parameter List, writes it, saves the parameters to a file and loads it back', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  const folder = await mkdtemp(path.join(tmpdir(), 'flight-deck-params-'))
  try {
    await downloadsTo(app, folder)
    const window = await app.firstWindow()
    const page = await openFullList(window)
    await page.locator('.param-search-input').fill('FENCE')
    await expect(page.locator('.param-list tbody tr[data-id]').first()).toHaveAttribute('data-id', /^FENCE_/u)
    await page.locator('tr[data-id="FENCE_RADIUS"]').click()
    const radius = page.locator('.detail [data-param="FENCE_RADIUS"] input')
    await expect(radius).toHaveValue('150')
    await radius.fill('175')
    await radius.press('Enter')
    await writeRadius(page, '175')
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}full-param-list.png` })
    await fileMenu(page, 'save-file')
    const saved = await savedFile(folder)
    expect(saved.name).toMatch(/^parameters-\d{4}-\d{2}-\d{2}\.param$/u)
    expect(saved.text).toContain('FENCE_RADIUS,175\n')
    const changed = path.join(folder, 'changed.param')
    await writeFile(changed, saved.text.replace('FENCE_RADIUS,175', 'FENCE_RADIUS,190'))
    await loadRadius(window, page, changed)
  } finally {
    await app.close()
  }
})

test('writes a value typed in the Full Parameter List with Mod+Enter (⌘↩ on macOS), as typed, without Enter first', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    const page = await openFullList(window)
    await page.locator('.param-search-input').fill('FENCE_RADIUS')
    await page.locator('tr[data-id="FENCE_RADIUS"]').click()
    const radius = page.locator('.detail [data-param="FENCE_RADIUS"]')
    await radius.locator('input').click()
    await radius.locator('input').press('ControlOrMeta+A')
    await radius.locator('input').pressSequentially('160')
    await radius.locator('input').press('ControlOrMeta+Enter')
    await expect(radius).toHaveAttribute('data-status', 'verified')
    await expect(page.locator('tr[data-id="FENCE_RADIUS"] .num')).toHaveText('160')
  } finally {
    await app.close()
  }
})

/**
 * Connects to the simulator, opens Config and downloads the parameters.
 *
 * @param window the app's window
 */
async function openConfig(window: Page): Promise<void> {
  await window.locator('[data-command-button="link.connect-sim"]').click()
  await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
  await window.locator('[data-command-button="nav.config"]').click()
  await window.locator('[data-command-button="params.download"]').click()
  await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded/u)
  await mkdir(SHOTS, { recursive: true })
}

test('has a page of chosen parameters, and the settings: units and shortcuts', async () => {
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${await mkdtemp(path.join(tmpdir(), 'fd-settings-'))}`] })
  try {
    const window = await app.firstWindow()
    await openConfig(window)
    // A page of one's own choosing.
    await window.locator('[data-nav-item="config.user-params"]').click()
    await window.getByTestId('user-params-search').fill('fence_rad')
    await window.locator('[data-add="FENCE_RADIUS"]').click()
    await expect(window.locator('[data-param="FENCE_RADIUS"] input')).toHaveValue('150')
    await window.screenshot({ path: `${SHOTS}config-user-params.png` })
    // Flight Deck's settings: a unit, and a shortcut that then works.
    await window.locator('[data-nav-item="config.planner"]').click()
    await choose(window.locator('[data-setting="length"]'), 'ft')
    await window.locator('[data-nav-item="config.shortcuts"]').click()
    await window.getByTestId('keys-search').fill('flight data')
    const row = window.locator('[data-shortcut="nav.flight"]')
    await row.getByRole('button', { name: /^Change/u }).click()
    await window.keyboard.press('F8')
    await expect(row.locator('kbd')).toHaveText('F8')
    await window.screenshot({ path: `${SHOTS}config-shortcuts.png` })
    await window.keyboard.press('F8')
    await expect(window.locator('[data-quick="altitude"]')).toContainText('Altitude (ft)')
  } finally {
    await app.close()
  }
})

// A page is never cut off in a box of its own: in a small window, all of it scrolls together.
test('scrolls a page as a whole', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-scroll-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await window.setViewportSize({ width: 1000, height: 560 })
    await window.locator('[data-command-button="link.connect-sim"]').first().click()
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_0-9]+$/u)
    await window.locator('[data-command-button="nav.config"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toContainText('128 parameters')
    await window.locator('[data-nav-item="config.user-params"]').click()
    await window.getByTestId('user-params-search').fill('BATT_MONITOR')
    await window.locator('[data-add="BATT_MONITOR"]').click()
    await window.getByTestId('user-params-search').fill('A')
    const { height, whole } = await window.locator('.config-page')
      .evaluate(page => ({ height: page.clientHeight, whole: page.scrollHeight }))
    expect(height).toBe(whole)
    await choose(window.locator('.config-page'), 1)
  } finally {
    await app.close()
  }
})
