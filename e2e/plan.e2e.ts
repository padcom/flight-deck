import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Drags from a point of the window to another.
 *
 * @param window the window
 * @param from where the pointer goes down
 * @param to where it goes up
 */
async function drag(window: Page, from: [number, number], to: [number, number]): Promise<void> {
  await window.mouse.move(...from)
  await window.mouse.down()
  await window.mouse.move(...to, { steps: 5 })
  await window.mouse.up()
}

/**
 * Connects to the simulator and goes to the Flight Planner, whose map begins at the vehicle.
 *
 * @param window the window
 */
async function openPlanner(window: Page): Promise<void> {
  await window.locator('[data-command-button="link.connect-sim"]').click()
  await expect(window.getByTestId('hud-mode')).toHaveText('LOITER')
  await expect(window.locator('.flight-data .map')).toHaveAttribute('data-zoom', '16')
  await window.locator('[data-command-button="nav.plan"]').click()
}

/**
 * Adds three waypoints by clicking the map, and leaves the mode, after which a click adds none.
 *
 * @param window the window
 */
async function addThree(window: Page): Promise<void> {
  await window.locator('[data-command-button="mission.addOnMap"]').click()
  const { x, y, width, height } = (await window.locator('.plan-map .map').boundingBox())!
  await window.mouse.click(x + width * 0.35, y + height * 0.4)
  await window.mouse.click(x + width * 0.6, y + height * 0.35)
  await window.mouse.click(x + width * 0.65, y + height * 0.7)
  await expect(window.getByTestId('plan-items')).toHaveText('3')
  await window.keyboard.press('Escape')
  await window.mouse.click(x + width * 0.2, y + height * 0.8)
  await expect(window.getByTestId('plan-items')).toHaveText('3')
}

/**
 * The longitudes of the pins on the map.
 *
 * @param window the window
 * @returns them, in order
 */
function longitudes(window: Page): Promise<number[]> {
  return window.locator('.plan-pin').evaluateAll(all => all.map(one => Number(one.getAttribute('data-lon'))))
}

/**
 * Edits the mission: drags the last pin east, and makes the first item a takeoff to 35.1 m (which the vehicle has as a float).
 *
 * @param window the window
 */
async function edit(window: Page): Promise<void> {
  const lon = (await longitudes(window))[2]!
  const pin = (await window.locator('.plan-pin').nth(2).boundingBox())!
  const [x, y] = [pin.x + pin.width / 2, pin.y + pin.height / 2]
  await drag(window, [x, y], [x + 80, y - 20])
  await expect.poll(async () => (await longitudes(window))[2]).toBeGreaterThan(lon)
  const first = window.locator('[data-row]').first()
  await first.getByLabel('Command', { exact: true }).selectOption('Take off')
  await first.locator('[data-col="alt"] input').fill('35.1')
  await mkdir(SHOTS, { recursive: true })
  await window.screenshot({ path: `${SHOTS}plan.png` })
}

/**
 * Writes the mission, holding the confirmation (the simulated Copter is armed). Another test's window opening over this one ends
 * the hold, as it should: then it is held again.
 *
 * @param window the window
 */
async function writeHeld(window: Page): Promise<void> {
  await window.locator('[data-command-button="mission.write"]').click()
  const hold = window.locator('.command-confirm [data-answer="yes"]')
  await expect(async () => {
    await hold.hover({ timeout: 1000 })
    await window.mouse.down()
    await window.waitForTimeout(1600)
    await window.mouse.up()
    await expect(hold).toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 12_000 })
  await expect(window.getByText('Mission written and checked: 3 items')).toBeVisible()
}

// A mission drawn on the map, edited, written to the simulator, cleared here and read back from it.
test('plans a mission on the map, writes it to the vehicle, and reads it back', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-plan-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    const items = window.getByTestId('plan-items')
    await openPlanner(window)
    await addThree(window)
    await edit(window)
    const planned = await longitudes(window)
    await writeHeld(window)
    await window.locator('[data-command-button="mission.clear"]').click()
    await expect(items).toHaveText('0')
    await window.locator('[data-command-button="mission.read"]').click()
    await expect(items).toHaveText('3')
    expect(await longitudes(window)).toEqual(planned)
    await expect(window.locator('[data-row]').first().locator('[data-col="alt"] input')).toHaveValue('35.1')
    await window.keyboard.press('ControlOrMeta+z')
    await expect(items).toHaveText('0')
  } finally {
    await app.close()
  }
})
