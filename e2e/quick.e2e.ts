import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type ElectronApplication, type Page, _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Runs with the app's window, on a profile.
 *
 * @param profile the profile's folder
 * @param work what is done
 */
async function inApp(profile: string, work: (window: Page, app: ElectronApplication) => Promise<void>): Promise<void> {
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    await work(await app.firstWindow(), app)
  } finally {
    await app.close()
  }
}

/**
 * Chooses the battery's voltage for the first cell (a double click) and the time in the air for the second (Enter), then four
 * columns of two from the menu of the right button.
 *
 * @param window the window
 */
async function configure(window: Page): Promise<void> {
  const cells = window.locator('.quick-cell')
  await cells.nth(0).click()
  await expect(window.locator('.quick-picker')).toHaveCount(0)
  // Long enough that the click before is no part of the double click, whose own second click would close the list.
  await window.waitForTimeout(800)
  await cells.nth(0).dblclick()
  await window.screenshot({ path: `${SHOTS}quick-picker.png` })
  await window.locator('[data-field="voltage"]').click()
  await expect(cells.nth(0)).toHaveAttribute('data-quick', 'voltage')
  // The dialog gives the focus back as it closes.
  await expect(window.locator('.quick-picker')).toHaveCount(0)
  await expect(cells.nth(0)).toBeFocused()
  await cells.nth(1).focus()
  await window.keyboard.press('Enter')
  // The search takes the keys once the list is open.
  await expect(window.locator('.quick-picker input')).toBeFocused()
  await window.keyboard.type('time in')
  await window.keyboard.press('Enter')
  await expect(cells.nth(1)).toHaveAttribute('data-quick', 'timeInAir')
  await cells.nth(3).click({ button: 'right' })
  await window.getByRole('menuitem', { name: 'Set rows and columns' }).click()
  await window.locator('[data-arg="columns"] input').fill('4')
  await window.locator('[data-arg="rows"] input').fill('2')
  await window.locator('.command-args [data-answer="yes"]').click()
  await expect(cells).toHaveCount(8)
}

// The Quick view is arranged as in Mission Planner, and is so again the next time the app starts.
test('chooses what the Quick view shows, and keeps it', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-quick-'))
  await mkdir(SHOTS, { recursive: true })
  await inApp(profile, async window => {
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.locator('[data-quick="altitude"] .value')).not.toHaveText('—')
    await expect(window.locator('.quick-cell')).toHaveCount(6)
    await window.screenshot({ path: `${SHOTS}quick.png` })
    await configure(window)
    await expect(window.locator('[data-quick="timeInAir"] .value')).toHaveText(/^0:\d\d$/u)
    await window.screenshot({ path: `${SHOTS}quick-eight.png` })
  })
  await inApp(profile, async window => {
    await expect(window.locator('.quick-cell')).toHaveCount(8)
    await expect(window.locator('.quick-cell').nth(0)).toHaveAttribute('data-quick', 'voltage')
  })
})
