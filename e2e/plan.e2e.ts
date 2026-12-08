import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { choose } from './choose'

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
  return window.locator('.plan-map .plan-pin').evaluateAll(all => all.map(one => Number(one.getAttribute('data-lon'))))
}

/**
 * Edits the mission: drags the last pin east, and makes the first item a takeoff to 35.1 m (which the vehicle has as a float).
 *
 * @param window the window
 */
async function edit(window: Page): Promise<void> {
  const lon = (await longitudes(window))[2]!
  const pin = (await window.locator('.plan-map .plan-pin').nth(2).boundingBox())!
  const [x, y] = [pin.x + pin.width / 2, pin.y + pin.height / 2]
  await drag(window, [x, y], [x + 80, y - 20])
  await expect.poll(async () => (await longitudes(window))[2]).toBeGreaterThan(lon)
  const first = window.locator('[data-row]').first()
  await choose(first.getByLabel('Command', { exact: true }), 'Take off')
  await first.locator('[data-col="alt"] input').fill('35.1')
  await mkdir(SHOTS, { recursive: true })
  await window.screenshot({ path: `${SHOTS}plan.png` })
}

/**
 * Writes the mission, holding the confirmation (the simulated Copter is armed). Another test's window opening over this one ends
 * the hold, as it should: then it is held again.
 *
 * @param window the window
 * @param kind what is written
 */
async function writeHeld(window: Page, kind = 'mission'): Promise<void> {
  await window.locator(`[data-command-button="${kind}.write"]`).click()
  const hold = window.locator('.command-confirm [data-answer="yes"]')
  await expect(async () => {
    await hold.hover({ timeout: 1000 })
    await window.mouse.down()
    await window.waitForTimeout(1600)
    await window.mouse.up()
    await expect(hold).toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 12_000 })
  await expect(window.getByText(/written and checked: 3 items/u)).toBeVisible()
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
    await window.getByRole('button', { name: 'Edit', exact: true }).click()
    await window.getByRole('menuitem', { name: 'Clear the mission' }).click()
    await expect(items).toHaveText('0')
    await window.locator('[data-command-button="mission.read"]').click()
    await expect(items).toHaveText('3')
    expect(await longitudes(window)).toEqual(planned)
    await expect(window.locator('[data-row]').first().locator('[data-col="alt"] input')).toHaveValue('35.1')
    await window.locator('.plan-map .map').click({ button: 'right', position: { x: 300, y: 200 } })
    await window.getByRole('menuitem', { name: /^Add here: Land/u }).click()
    await expect(items).toHaveText('4')
    await window.keyboard.press('ControlOrMeta+z')
    await expect(items).toHaveText('3')
    await window.keyboard.press('ControlOrMeta+z')
    await expect(items).toHaveText('0')
  } finally {
    await app.close()
  }
})

// A fence drawn on the map, written to the simulator, cleared here and read back from it.
test('draws a fence, writes it to the vehicle, and reads it back', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-fence-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await openPlanner(window)
    const map = window.locator('.plan-map .map')
    await choose(window.getByTestId('plan-layer'), 'Fences')
    await window.getByRole('button', { name: 'Polygon to stay in' }).click()
    const { x, y, width, height } = (await map.boundingBox())!
    const click = (right: number, down: number): Promise<void> => window.mouse.click(x + width * right, y + height * down)
    await click(0.3, 0.3)
    await click(0.7, 0.3)
    await click(0.6, 0.8)
    await window.locator('[data-command-button="area.done"]').click()
    await expect(window.locator('.area-handle')).toHaveCount(3)
    await window.screenshot({ path: `${SHOTS}plan-fence.png` })
    await writeHeld(window, 'fence')
    await window.locator('[data-command-button="area.clear"]').click()
    await expect(window.locator('.area-handle')).toHaveCount(0)
    await window.locator('[data-command-button="nav.flight"]').click()
    await expect(window.locator('.flight-data polygon.area')).toHaveCount(1)
    await window.locator('[data-command-button="nav.plan"]').click()
    await window.locator('[data-command-button="fence.read"]').click()
    await expect(window.locator('.area-handle')).toHaveCount(3)
    await window.locator('[data-command-button="nav.flight"]').click()
    await expect(window.locator('.flight-data polygon.area')).toHaveCount(1)
  } finally {
    await app.close()
  }
})

// A survey of a polygon drawn on the map: its route is seen before it is made.
test('shows a survey on the map before making it', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-survey-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await openPlanner(window)
    await choose(window.getByTestId('plan-layer'), 'Survey polygon')
    await window.locator('[data-command-button="polygon.draw"]').click()
    const { x, y, width, height } = (await window.locator('.plan-map .map').boundingBox())!
    await window.mouse.click(x + width * 0.35, y + height * 0.3)
    await window.mouse.click(x + width * 0.65, y + height * 0.3)
    await window.mouse.click(x + width * 0.5, y + height * 0.8)
    await window.locator('[data-command-button="area.done"]').click()
    const route = await window.getByTestId('survey-preview').getAttribute('points')
    await choose(window.getByTestId('survey-camera'), 'Sony A6000')
    await expect(window.getByTestId('survey-figures')).toContainText('Resolution 1.0 cm/px')
    await expect(window.getByTestId('survey-preview')).not.toHaveAttribute('points', route!)
    await window.getByText('Show the pictures on the map').click()
    await expect(window.locator('.survey-picture').first()).toBeVisible()
    await window.screenshot({ path: `${SHOTS}plan-survey.png` })
    await window.locator('[data-command-button="survey.camera"]').click()
    await expect(window.getByTestId('plan-items')).not.toHaveText('0')
    await expect(window.getByTestId('survey-preview')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

// A search made on the map, and changed after it is in the mission.
test('puts a search in the mission, and changes it', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-pattern-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await openPlanner(window)
    await window.getByRole('button', { name: 'Patterns' }).click()
    await window.getByRole('menuitem', { name: 'Search in an expanding square' }).click()
    const { x, y, width, height } = (await window.locator('.plan-map .map').boundingBox())!
    await window.mouse.click(x + width * 0.5, y + height * 0.5)
    await window.locator('[data-command-button="pattern.put"]').click()
    await expect(window.getByTestId('plan-items')).not.toHaveText('0')
    const before = await window.getByTestId('plan-items').textContent()
    await window.locator('[data-row]').first().click({ position: { x: 4, y: 4 } })
    await window.getByRole('button', { name: 'Patterns' }).click()
    await window.getByRole('menuitem', { name: 'Change the pattern of the item' }).click()
    await window.getByLabel('Legs').fill('4')
    await window.keyboard.press('Tab')
    await window.screenshot({ path: `${SHOTS}plan-search.png` })
    await window.locator('[data-command-button="pattern.put"]').click()
    await expect(window.getByTestId('plan-items')).not.toHaveText(before!)
    await window.screenshot({ path: `${SHOTS}plan-search-put.png` })
  } finally {
    await app.close()
  }
})
