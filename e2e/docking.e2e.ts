import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type ElectronApplication, type Page, _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Runs a command from the palette.
 *
 * @param window the window
 * @param words what is typed in the palette
 */
async function runPalette(window: Page, words: string): Promise<void> {
  await window.locator('[data-command-button="app.palette"]').click()
  await window.getByRole('combobox').fill(words)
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
    BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('index.html'))?.close()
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
