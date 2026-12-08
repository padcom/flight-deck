import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type ElectronApplication, type Page, _electron as electron, expect, test } from '@playwright/test'
import { command } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Runs a command from the palette.
 *
 * @param window the window
 * @param words what is typed in the palette
 */
async function runPalette(window: Page, words: string): Promise<void> {
  await command(window, words)
  await window.keyboard.press('Enter')
}

/**
 * A panel's width.
 *
 * @param window the window
 * @param panel the panel
 * @returns its width (px)
 */
async function widthOf(window: Page, panel: string): Promise<number> {
  return (await window.locator(`[data-dock-panel="${panel}"]`).boundingBox())?.width ?? 0
}

/**
 * The panels' own windows.
 *
 * @param app the app
 * @returns their pages
 */
function popouts(app: ElectronApplication): Page[] {
  return app.windows().filter(page => page.url().endsWith('popout.html'))
}

/**
 * Closes the main window, as the user does.
 *
 * @param app the app
 */
async function closeMain(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('index.html'))?.close()
  })
}

// The HUD in a window of its own: styled as in the main one, drawn from the same vehicle, there while another screen is shown,
// and back in its place when its window is closed.
test('puts the HUD in a window of its own, where it stays live on another screen, and back', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await runPalette(window, "Reset Flight Data's layout")
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}docking.png` })
    const opened = app.waitForEvent('window')
    await runPalette(window, 'Open in its own window: HUD')
    const hud = await opened
    await expect(hud.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await expect(window.getByTestId('hud-mode')).toHaveCount(0)
    await expect(hud.locator('.hud-pane')).toHaveCSS('display', 'flex')
    await window.locator('[data-command-button="nav.setup"]').click()
    await runPalette(window, 'flight mode: guided')
    await expect(hud.getByTestId('hud-mode')).toHaveText('GUIDED')
    await hud.screenshot({ path: `${SHOTS}docking-hud-window.png` })
    const closed = hud.waitForEvent('close')
    await hud.locator('[data-command-button="view.dock"]').click()
    await closed
    await window.locator('[data-command-button="nav.flight"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText('GUIDED')
    await expect(window.locator('[data-dock-panel="hud"]')).toBeVisible()
  } finally {
    await app.close()
  }
})

// The layout is kept: a panel made wider is as wide when the app is started again; Reset puts it back. With a profile of its own,
// so that no other test changes what is kept.
test('keeps the layout for the next start, resized from the palette, and resets it', async () => {
  const args = [DESKTOP, `--user-data-dir=${await mkdtemp(path.join(tmpdir(), 'flight-deck-docking-'))}`]
  const first = await electron.launch({ args })
  let wider: number
  try {
    const window = await first.firstWindow()
    await expect.poll(() => widthOf(window, 'hud')).toBeGreaterThan(300)
    const before = await widthOf(window, 'hud')
    await runPalette(window, 'Resize: HUD wider')
    await expect.poll(() => widthOf(window, 'hud')).toBeGreaterThan(before + 40)
    wider = await widthOf(window, 'hud')
  } finally {
    await first.close()
  }
  const second = await electron.launch({ args })
  try {
    const window = await second.firstWindow()
    await expect.poll(() => widthOf(window, 'hud')).toBeCloseTo(wider, -1)
    await runPalette(window, "Reset Flight Data's layout")
    await expect.poll(() => widthOf(window, 'hud')).toBeLessThan(wider - 40)
  } finally {
    await second.close()
  }
})

// A panel in a window of its own when the app is closed is in one when it is started again, and the windows close with the app.
test('opens a panel\'s own window again at the next start', async () => {
  const args = [DESKTOP, `--user-data-dir=${await mkdtemp(path.join(tmpdir(), 'flight-deck-docking-'))}`]
  const first = await electron.launch({ args })
  try {
    const opened = first.waitForEvent('window', page => page.url().endsWith('popout.html'))
    await runPalette(await first.firstWindow(), 'Open in its own window: Map')
    await expect((await opened).locator('[data-dock-panel="map"]')).toBeVisible()
    // As a user closes the app: by its main window.
    const ended = new Promise(resolve => { first.process().once('exit', resolve) })
    await closeMain(first)
    await ended
  } finally {
    await first.close().catch(() => undefined)
  }
  const second = await electron.launch({ args })
  try {
    await second.firstWindow()
    await expect.poll(() => popouts(second).length, { timeout: 10_000 }).toBe(1)
    await expect(popouts(second)[0]!.locator('[data-dock-panel="map"]')).toBeVisible()
  } finally {
    await second.close()
  }
})

/**
 * Chooses in the Window menu.
 *
 * @param app the app
 * @param id the item
 */
async function chooseInMenu(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, item) => Menu.getApplicationMenu()!.getMenuItemById(item)!.click(), id)
}

/**
 * Whether an item of the Window menu has a tick.
 *
 * @param app the app
 * @param id the item
 * @returns true when it has
 */
function ticked(app: ElectronApplication, id: string): Promise<boolean | undefined> {
  return app.evaluate(({ Menu }, item) => Menu.getApplicationMenu()?.getMenuItemById(item)?.checked, id)
}

/**
 * Checks that panels are together in a place, the first in front.
 *
 * @param window the window
 * @param panels the panels
 */
async function holds(window: Page, panels: string[]): Promise<void> {
  const tabOf = (panel: string | undefined) => window.locator(`[data-dock-tab="${panel}"]`)
  const place = window.locator('.dv-groupview', { has: tabOf(panels[0]) })
  await expect(place.locator('[data-dock-tab]')).toHaveCount(panels.length)
  await Promise.all(panels.map(panel => expect(place.locator(tabOf(panel))).toBeVisible()))
  await expect(place.locator('.dv-active-tab [data-dock-tab]')).toHaveAttribute('data-dock-tab', panels[0]!)
}

/**
 * Checks the default arrangement: the three places, each with its panels' tabs, the first in front.
 *
 * @param window the window
 */
async function arranged(window: Page): Promise<void> {
  const places = [['hud', 'preflight'], ['quick', 'messages', 'actions'], ['map', 'status']]
  await Promise.all(places.map(panels => holds(window, panels)))
}

/**
 * Closes panels at their tabs, and opens and closes some from the menu.
 *
 * @param app the app
 * @param window its window
 */
async function closeAndOpen(app: ElectronApplication, window: Page): Promise<void> {
  const panel = (id: string) => window.locator(`[data-dock-panel="${id}"]`)
  const tab = (id: string) => window.locator('.dv-tab', { has: window.locator(`[data-dock-tab="${id}"]`) })
  await expect.poll(() => ticked(app, 'panel-status')).toBe(true)
  expect(await ticked(app, 'panel-gauges')).toBe(false)
  await arranged(window)
  const [button, head] = [(await tab('map').locator('button').boundingBox())!, (await tab('map').boundingBox())!]
  expect(button.y + button.height).toBeLessThanOrEqual(head.y + head.height)
  await tab('actions').locator('[data-command-button="view.close"]').click()
  await tab('map').locator('[data-command-button="view.close"]').click()
  await expect(panel('map')).toHaveCount(0)
  await expect.poll(() => ticked(app, 'panel-map')).toBe(false)
  await window.screenshot({ path: `${SHOTS}docking-closed.png` })
  await window.locator('[data-command-button="nav.setup"]').click()
  await chooseInMenu(app, 'panel-map')
  await expect(panel('map')).toBeVisible()
  await expect.poll(() => ticked(app, 'panel-map')).toBe(true)
  await chooseInMenu(app, 'panel-hud')
  await expect(panel('hud')).toHaveCount(0)
}

/**
 * Closes a panel that is in a window of its own, from the menu.
 *
 * @param app the app
 * @param window its window
 */
async function closeOwnWindow(app: ElectronApplication, window: Page): Promise<void> {
  const opened = app.waitForEvent('window', page => page.url().endsWith('popout.html'))
  await runPalette(window, 'Open in its own window: Status')
  const out = await opened
  await expect(out.locator('[data-dock-panel="status"] [data-status]').first()).toBeVisible()
  const gone = out.waitForEvent('close')
  await chooseInMenu(app, 'panel-status')
  await gone
  await expect.poll(() => ticked(app, 'panel-status')).toBe(false)
}

// Every panel of Flight Data can be closed at its tab and opened from the Window menu, which knows those open. What was
// closed stays closed at the next start.
test('closes panels and opens them from the Window menu', async () => {
  const args = [DESKTOP, `--user-data-dir=${await mkdtemp(path.join(tmpdir(), 'flight-deck-docking-'))}`]
  const first = await electron.launch({ args })
  try {
    const window = await first.firstWindow()
    await closeAndOpen(first, window)
    await closeOwnWindow(first, window)
  } finally {
    await first.close()
  }
  const second = await electron.launch({ args })
  try {
    await second.firstWindow()
    await expect.poll(() => ticked(second, 'panel-map')).toBe(true)
    expect(await ticked(second, 'panel-hud')).toBe(false)
    expect(await ticked(second, 'panel-actions')).toBe(false)
    await chooseInMenu(second, 'panel-reset')
    await expect.poll(() => ticked(second, 'panel-hud')).toBe(true)
  } finally {
    await second.close()
  }
})
