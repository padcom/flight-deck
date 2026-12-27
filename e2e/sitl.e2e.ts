// ArduPilot's own simulator (SITL), one kind of vehicle after the other: only where FLIGHT_DECK_SITL says where ArduPilot was
// built (`./waf configure --board sitl && ./waf copter heli plane rover sub`).
import { type ChildProcess, spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { choose } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))
const ARDUPILOT = process.env.FLIGHT_DECK_SITL

/** The Copter's parameters. */
const COPTER = 'default_params/copter.parm'

/** The QuadPlane's parameters. */
const QUADPLANE = 'default_params/quadplane.parm'

/** The vehicles: how each is simulated, the modes it is armed in and flies its mission in, and the mode it ends in. */
const VEHICLES = [
  { name: 'copter', program: 'arducopter', model: '+', params: COPTER, arm: 'Guided', home: 'Return to launch' },
  { name: 'plane', program: 'arduplane', model: 'plane', params: 'models/plane.parm', arm: 'AUTO', home: 'RTL' },
  { name: 'quadplane', program: 'arduplane', model: 'quadplane', params: QUADPLANE, arm: 'AUTO', home: 'QRTL' },
  { name: 'rover', program: 'ardurover', model: 'rover', params: 'default_params/rover.parm', arm: 'GUIDED', home: 'RTL' },
  { name: 'sub', program: 'ardusub', model: 'vectored', params: 'default_params/sub.parm', arm: 'GUIDED', home: 'POSHOLD' },
]

/**
 * Starts a simulator.
 *
 * @param vehicle the vehicle
 * @param instance which, so that each has its own port
 * @param speedup how much faster than it is the time goes
 * @returns the simulator
 */
async function simulate(vehicle: typeof VEHICLES[number], instance: number, speedup = 1): Promise<ChildProcess> {
  const cwd = await mkdtemp(path.join(tmpdir(), `flight-deck-${vehicle.name}-`))
  const defaults = path.join(ARDUPILOT!, 'Tools/autotest', vehicle.params)

  const simulator = spawn(path.join(ARDUPILOT!, 'build/sitl/bin', vehicle.program), [
    '--model',
    vehicle.model,
    '--home',
    '52.2297,21.0122,100,0',
    '--speedup',
    String(speedup),
    `-I${instance}`,
    '--defaults',
    defaults,
  ], { cwd, stdio: ['ignore', 'pipe', 'ignore'] })
  await new Promise<void>((resolve, reject) => {
    simulator.stdout.on('data', data => String(data).includes('Waiting for connection') && resolve())
    simulator.once('exit', code => reject(new Error(`the simulator ended: ${code}`)))
    simulator.once('error', reject)
  })

  return simulator
}

/**
 * Connects over TCP.
 *
 * @param window the window
 * @param port the port
 */
async function connect(window: Page, port: number): Promise<void> {
  await window.locator('[data-command-button="link.connect.ask"]').click()
  await choose(window.locator('[data-arg="kind"]'), 4)
  await window.locator('[data-arg="host"] input').fill('127.0.0.1')
  await window.locator('[data-arg="port"] input').fill(String(port))
  await window.locator('dialog [data-answer="yes"]').click()
  await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_0-9]+$/u, { timeout: 20_000 })
}

/**
 * Opens every page of Setup or Config.
 *
 * @param window the window
 * @param view which
 * @returns the pages that are missing
 */
async function missingPages(window: Page, view: 'setup' | 'config'): Promise<string[]> {
  await window.locator(`[data-command-button="nav.${view}"]`).click()
  const items = window.locator(`[data-view="${view}"] [data-nav-item]`)
  await expect(items.first()).toBeVisible()
  const ids = await items.evaluateAll(all => all.map(one => one.getAttribute('data-nav-item')!))
  const missing: string[] = []
  await ids.reduce(async (before, id) => {
    await before
    await window.locator(`[data-nav-item="${id}"]`).click()
    await expect(window.locator(`[data-page="${id}"]`)).toBeVisible()
    const empty = await window.locator(`[data-page="${id}"] .empty`).count()
    missing.push(...empty > 0 ? [id] : [])
  }, Promise.resolve())

  return missing
}

/**
 * Opens the list of a field of bits that has others under it: a click on one of its rows that another field would take fails.
 *
 * @param window the window
 */
async function listOverFields(window: Page): Promise<void> {
  await window.locator('[data-command-button="nav.setup"]').click()
  await window.locator('[data-nav-item="setup.serial-ports"]').click()
  const field = window.locator('[data-param="SERIAL1_OPTIONS"] .bit-field')
  await field.locator('input').click()
  await window.screenshot({ path: `${SHOTS}bits.png` })
  const row = field.getByRole('option').nth(1)
  await row.click()
  await expect(row).toHaveAttribute('aria-selected', 'true')
  await row.click()
  await window.keyboard.press('Escape')
}

/**
 * Answers what is asked before a command, if anything is: holds, or clicks.
 *
 * @param window the window
 */
async function confirm(window: Page): Promise<void> {
  const yes = window.locator('.command-confirm [data-answer="yes"]')
  await window.waitForTimeout(700)
  await expect(async () => {
    if (await yes.count() > 0) {
      await yes.hover({ timeout: 1000 })
      await window.mouse.down()
      await window.waitForTimeout(1700)
      await window.mouse.up()
    }
    await expect(yes).toHaveCount(0, { timeout: 500 })
  }).toPass({ timeout: 15_000 })
}

/**
 * Puts the vehicle in a mode, once it lets itself be (some need to know where they are first).
 *
 * @param window the window
 * @param mode the mode's words
 */
async function setMode(window: Page, mode: string): Promise<void> {
  const named = mode === 'Return to launch' ? 'RTL' : mode
  await expect(async () => {
    await choose(window.getByTestId('mode-select'), mode)
    await window.getByRole('button', { name: 'Set mode' }).click()
    await confirm(window)
    await expect(window.getByTestId('hud-mode')).toHaveText(new RegExp(`^${named}$`, 'iu'), { timeout: 3000 })
  }).toPass({ timeout: 60_000 })
}

/**
 * Plans three items where the vehicle is, the first a takeoff for what flies, and writes them.
 *
 * @param window the window
 * @param flies whether it flies
 * @param depth the altitude of every item, if not the planner's
 */
async function plan(window: Page, flies: boolean, depth: string | null): Promise<void> {
  await window.locator('[data-command-button="nav.plan"]').click()
  await window.locator('[data-command-button="mission.addOnMap"]').click()
  const { x, y, width, height } = (await window.locator('.plan-map .map').boundingBox())!
  await [[0.5, 0.45], [0.6, 0.4], [0.55, 0.3]].reduce(async (before, [across, down]) => {
    await before
    await window.mouse.click(x + width * across!, y + height * down!)
  }, Promise.resolve())
  await expect(window.getByTestId('plan-items')).toHaveText('3')

  if (flies) {
    await choose(window.locator('[data-row]').first().getByLabel('Command', { exact: true }), 'Take off')
  }
  await [0, 1, 2].slice(0, depth === null ? 0 : 3).reduce(async (before, row) => {
    await before
    await window.locator('[data-row]').nth(row).locator('[data-col="alt"] input').fill(depth!)
    await window.keyboard.press('Tab')
  }, Promise.resolve())
  await window.locator('[data-command-button="mission.write"]').click()
  await confirm(window)
  await expect(window.getByText(/written and checked: 3 items/u)).toBeVisible()
}

/**
 * Arms the vehicle, once it lets itself be.
 *
 * @param window the window
 */
async function arm(window: Page): Promise<void> {
  await expect(async () => {
    await window.locator('[data-command-button="vehicle.arm"]').filter({ visible: true }).click({ timeout: 1000 })
    await confirm(window)
    await expect(window.getByTestId('hud-armed')).toHaveText('ARMED', { timeout: 3000 })
  }).toPass({ timeout: 60_000 })
  // (why it did not let itself be armed is shown in front of them)
  await window.locator('[data-dock-tab="actions"]').click()
}

/**
 * Waits for a vehicle that flies to know how high the ground is, which it has from this app.
 *
 * @param window the window
 * @param flies whether it flies
 */
async function ground(window: Page, flies: boolean): Promise<void> {
  await window.locator('[data-dock-tab="status"]').click()

  if (flies) {
    await expect(window.locator('[data-status="groundAlt"] dd')).toHaveText(/\d/u, { timeout: 60_000 })
  }
}

/**
 * Has a vehicle fly its mission, and come home.
 *
 * @param window the window
 * @param vehicle the vehicle
 */
async function fly(window: Page, vehicle: typeof VEHICLES[number]): Promise<void> {
  await window.locator('[data-command-button="nav.flight"]').click()
  await window.locator('[data-dock-tab="actions"]').click()
  await expect(window.locator('.hud-cells')).toContainText(/3D|RTK/u, { timeout: 60_000 })
  await expect(window.locator('.flight-data .map')).toHaveAttribute('data-zoom', '16', { timeout: 60_000 })
  await ground(window, !['rover', 'sub'].includes(vehicle.name))
  await plan(window, !['rover', 'sub'].includes(vehicle.name), vehicle.name === 'sub' ? '-5' : null)
  await window.locator('[data-command-button="nav.flight"]').click()
  await window.locator('[data-dock-tab="actions"]').click()
  await setMode(window, vehicle.arm)
  await arm(window)

  if (vehicle.arm !== 'AUTO') {
    await window.locator('.actions-tab [data-command-button="vehicle.missionStart"]').click()
    await confirm(window)
  }
  await expect(window.getByTestId('hud-mode')).toHaveText('AUTO', { timeout: 10_000 })
  await expect.poll(async () => Number(await window.locator('.hud-frame text.number').first().textContent()), { timeout: 60_000 })
    .toBeGreaterThan(0.4)
  await window.screenshot({ path: `${SHOTS}sitl-${vehicle.name}.png` })
  await setMode(window, vehicle.home)
}

/**
 * Downloads the parameters, and looks at the steps before the first use: a vehicle that ArduPilot arms has none left to do.
 *
 * @param window the window
 * @param name the vehicle's name
 */
async function nothingToDo(window: Page, name: string): Promise<void> {
  await window.locator('[data-command-button="nav.setup"]').click()
  await window.locator('[data-command-button="params.download"]').click()
  await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters, downloaded/u, { timeout: 60_000 })
  const steps = window.locator('[data-page="setup.first-use"]')
  await expect(steps.locator('[data-step]').first()).toBeVisible()
  await mkdir(SHOTS, { recursive: true })
  await window.screenshot({ path: `${SHOTS}first-use-${name}.png` })
  await expect(steps.locator('[data-status="todo"]')).toHaveCount(0)
}

/**
 * The whole of a vehicle's test.
 *
 * @param vehicle the vehicle
 * @param instance which simulator it is
 */
async function tryOut(vehicle: typeof VEHICLES[number], instance: number): Promise<void> {
  const simulator = await simulate(vehicle, instance)
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-sitl-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    const errors: string[] = []
    window.on('pageerror', error => errors.push(String(error)))
    await mkdir(SHOTS, { recursive: true })
    await connect(window, 5760 + instance * 10)
    await nothingToDo(window, vehicle.name)
    const missing = [...await missingPages(window, 'setup'), ...await missingPages(window, 'config')]
    // (what has no parameters on a vehicle that does not fly)
    expect(missing.filter(id => !['setup.adsb', 'setup.parachute'].includes(id))).toEqual([])
    await listOverFields(window)
    await fly(window, vehicle)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    simulator.kill()
  }
}

/**
 * The altitude the HUD says.
 *
 * @param window the window
 * @returns metres
 */
async function altitude(window: Page): Promise<number> {
  return Number(await window.locator('.hud-frame text[data-hud="altitude"]').textContent())
}

/**
 * Resumes a mission from its third item.
 *
 * @param window the window
 */
async function resume(window: Page): Promise<void> {
  await window.locator('[data-command-button="mission.resume.ask"]').click()
  await window.locator('[data-arg="seq"] input').fill('3')
  // (held: it is dangerous)
  await expect(window.locator('dialog [data-answer="yes"]')).toHaveAttribute('data-armed', 'true')
  await window.locator('dialog [data-answer="yes"]').hover()
  await window.mouse.down()
  await window.waitForTimeout(1700)
  await window.mouse.up()
  await confirm(window)
}

/**
 * Has a vehicle take off in GUIDED, and goes on from the second item of a mission.
 *
 * @param vehicle the vehicle
 * @param instance which simulator it is
 */
async function takeOff(vehicle: typeof VEHICLES[number], instance: number): Promise<void> {
  const simulator = await simulate(vehicle, instance)
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-sitl-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await connect(window, 5760 + instance * 10)
    await window.locator('[data-dock-tab="actions"]').click()
    await expect(window.locator('.hud-cells')).toContainText(/3D|RTK/u, { timeout: 60_000 })
    await expect(window.locator('.flight-data .map')).toHaveAttribute('data-zoom', '16', { timeout: 60_000 })
    await plan(window, true, null)
    await window.locator('[data-command-button="nav.flight"]').click()
    await window.locator('[data-dock-tab="actions"]').click()
    await setMode(window, vehicle.name === 'copter' ? 'Guided' : 'GUIDED')
    await arm(window)
    await window.locator('[data-command-button="vehicle.takeoff.ask"]').click()
    await window.locator('[data-arg="altitude"] input').fill('15')
    await window.locator('dialog [data-answer="yes"]').click()
    await expect.poll(() => altitude(window), { timeout: 90_000 }).toBeGreaterThan(12)
    await resume(window)
    await expect(window.getByTestId('hud-mode')).toHaveText('AUTO', { timeout: 20_000 })
  } finally {
    await app.close()
    simulator.kill()
  }
}

VEHICLES.filter(({ name }) => ['copter', 'quadplane'].includes(name)).forEach((vehicle, i) => {
  test(`${vehicle.name}: takes off in GUIDED, and resumes a mission`, async () => {
    test.skip(ARDUPILOT === undefined, 'ArduPilot\'s simulator is not here')
    test.setTimeout(300_000)
    await takeOff(vehicle, 30 + i)
  })
})

VEHICLES.forEach((vehicle, i) => {
  test(`${vehicle.name}: shows every page, flies a mission and comes home`, async () => {
    test.skip(ARDUPILOT === undefined, 'ArduPilot\'s simulator is not here')
    test.setTimeout(240_000)
    await tryOut(vehicle, 20 + i)
  })
})

// Its steps before the first use are its own: the rotor, and the motor interlock.
test('heli: has nothing left to do before its first use', async () => {
  test.skip(ARDUPILOT === undefined, 'ArduPilot\'s simulator is not here')
  test.setTimeout(120_000)
  const params = 'default_params/copter-heli.parm'
  const heli = { name: 'heli', program: 'arducopter-heli', model: 'heli', params, arm: '', home: '' }
  const simulator = await simulate(heli, 60)
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-sitl-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await connect(window, 5760 + 600)
    await nothingToDo(window, heli.name)
    await expect(window.locator('[data-step="interlock"]')).toHaveAttribute('data-status', 'done')
  } finally {
    await app.close()
    simulator.kill()
  }
})

/** The landings: whose, the command in the menu, and the takeoff the vehicle has. */
const LANDINGS = [
  { name: 'plane', menu: 'Plan a fixed-wing landing', takeoff: 'Take off' },
  { name: 'quadplane', menu: 'Plan a VTOL landing', takeoff: 'VTOL take off' },
]

/**
 * Plans a takeoff, a waypoint and a landing, and writes them.
 *
 * @param window the window
 * @param landing the landing
 */
async function planLanding(window: Page, landing: typeof LANDINGS[number]): Promise<void> {
  await window.locator('[data-command-button="nav.plan"]').click()
  await window.locator('[data-command-button="mission.addOnMap"]').click()
  const { x, y, width, height } = (await window.locator('.plan-map .map').boundingBox())!
  await window.mouse.click(x + width * 0.5, y + height * 0.45)
  await window.mouse.click(x + width * 0.6, y + height * 0.2)
  await window.keyboard.press('Escape')
  await choose(window.locator('[data-row]').first().getByLabel('Command', { exact: true }), landing.takeoff)
  await window.getByRole('button', { name: 'Patterns' }).click()
  await window.getByRole('menuitem', { name: landing.menu }).click()
  await window.mouse.click(x + width * 0.45, y + height * 0.5)
  await window.screenshot({ path: `${SHOTS}landing-${landing.name}.png` })
  await window.locator('[data-command-button="pattern.put"]').click()
  await expect(window.getByTestId('plan-items')).toHaveText('4')
  await window.screenshot({ path: `${SHOTS}landing-${landing.name}-put.png` })
  await window.locator('[data-command-button="mission.write"]').click()
  await confirm(window)
  await expect(window.getByText(/written and checked: 4 items/u)).toBeVisible()
}

/**
 * Has a vehicle fly a landing, until it is on the ground and disarms itself.
 *
 * @param window the window
 * @param landing the landing
 */
async function flyLanding(window: Page, landing: typeof LANDINGS[number]): Promise<void> {
  await window.locator('[data-dock-tab="actions"]').click()
  await expect(window.locator('.hud-cells')).toContainText(/3D|RTK/u, { timeout: 60_000 })
  await expect(window.locator('.flight-data .map')).toHaveAttribute('data-zoom', '16', { timeout: 60_000 })
  await planLanding(window, landing)
  await window.locator('[data-command-button="nav.flight"]').click()
  await window.locator('[data-dock-tab="actions"]').click()
  await setMode(window, 'AUTO')
  await arm(window)
  await expect.poll(() => altitude(window), { timeout: 60_000 }).toBeGreaterThan(15)
  await window.waitForTimeout(40_000)
  await window.screenshot({ path: `${SHOTS}flying-${landing.name}.png` })
  await expect(window.getByTestId('hud-armed')).toHaveText('DISARMED', { timeout: 200_000 })
  expect(Math.abs(await altitude(window))).toBeLessThan(3)
  await window.screenshot({ path: `${SHOTS}landed-${landing.name}.png` })
}

/**
 * The whole of a landing's test.
 *
 * @param landing the landing
 * @param instance which simulator it is
 */
async function land(landing: typeof LANDINGS[number], instance: number): Promise<void> {
  const simulator = await simulate(VEHICLES.find(({ name }) => name === landing.name)!, instance, 4)
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-sitl-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await mkdir(SHOTS, { recursive: true })
    await connect(window, 5760 + instance * 10)
    await flyLanding(window, landing)
  } finally {
    await app.close()
    simulator.kill()
  }
}

LANDINGS.forEach((landing, i) => {
  test(`${landing.name}: lands as the planner's landing says`, async () => {
    test.skip(ARDUPILOT === undefined, 'ArduPilot\'s simulator is not here')
    test.setTimeout(400_000)
    await land(landing, 40 + i)
  })
})

/**
 * Plans a mission of three items and rehearses it.
 *
 * @param window the window
 * @param kind the vehicle, as it is named in the dialog
 * @param alt the altitude of the items
 */
async function rehearse(window: Page, kind: string, alt: string): Promise<void> {
  await window.locator('[data-command-button="nav.plan"]').click()
  await window.locator('[data-command-button="mission.addOnMap"]').click()
  const { x, y, width, height } = (await window.locator('.plan-map .map').boundingBox())!
  const places = [['52.2300', '21.0100'], ['52.2320', '21.0100'], ['52.2320', '21.0130']]
  await places.reduce(async (before, [lat, lon], i) => {
    await before
    await window.mouse.click(x + width * 0.5, y + height * (0.3 + i / 10))
    const row = window.locator('[data-row]').nth(i)
    await row.locator('[data-col="lat"] input').fill(lat!)
    await row.locator('[data-col="lon"] input').fill(lon!)
    await row.locator('[data-col="alt"] input').fill(alt)
    await window.keyboard.press('Tab')
  }, Promise.resolve())

  if (Number(alt) > 0) {
    const takeoff = kind === 'QuadPlane' ? 'VTOL take off' : 'Take off'
    await choose(window.locator('[data-row]').first().getByLabel('Command', { exact: true }), takeoff)
  }
  await window.locator('[data-command-button="mission.rehearse.ask"]').click()
  await choose(window.locator('[data-arg="kind"]'), kind)
  await window.locator('dialog [data-answer="yes"]').click()
  await expect(window.getByTestId('rehearsal-status')).toHaveText(/It took/u, { timeout: 200_000 })
  await expect(window.locator('[data-finding="notOwn"]')).toBeVisible()
  expect(await window.locator('[data-testid="rehearsal"] li.error').allInnerTexts()).toEqual([])
}

/**
 * The whole of a rehearsal's test.
 *
 * @param kind the vehicle, as it is named in the dialog
 * @param alt the altitude of the items
 */
async function tryRehearsal(kind: string, alt: string): Promise<void> {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-sitl-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    const program = path.join(ARDUPILOT!, 'build/sitl/bin/arducopter')
    await window.evaluate(form => localStorage.setItem('flight-deck:sitl', form), JSON.stringify({ program }))
    await window.reload()
    await rehearse(window, kind, alt)
  } finally {
    await app.close()
  }
}

const REHEARSED = [['Copter', '100'], ['Plane', '60'], ['QuadPlane', '60'], ['Rover', '0'], ['Sub', '-5']] as const
REHEARSED.forEach(([kind, alt]) => {
  test(`${kind}: rehearses a mission`, async () => {
    test.skip(ARDUPILOT === undefined, 'ArduPilot\'s simulator is not here')
    test.setTimeout(300_000)
    await tryRehearsal(kind, alt)
  })
})

// The vehicle forgets what it was asked for, and its TCP port closes.
test('copter: is followed again after it reboots', async () => {
  test.skip(ARDUPILOT === undefined, 'ArduPilot\'s simulator is not here')
  test.setTimeout(240_000)
  const simulator = await simulate(VEHICLES[0]!, 50)
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-sitl-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    const cells = window.locator('.hud-cells')
    await connect(window, 6260)
    await expect(cells).toContainText(/3D|RTK/u, { timeout: 60_000 })
    await window.locator('[data-dock-tab="actions"]').click()
    await window.locator('[data-command-button="vehicle.reboot"]').click()
    await confirm(window)
    await expect(cells).not.toContainText(/3D|RTK/u, { timeout: 30_000 })
    await expect(cells).toContainText(/3D|RTK/u, { timeout: 90_000 })
    await window.locator('[data-command-button="link.telemetry"]').click()
    await expect(window.getByText('The vehicle was asked for its telemetry.')).toBeVisible()
  } finally {
    await app.close()
    simulator.kill()
  }
})

/**
 * Chooses a QuadPlane's outputs in the wizard: a motor put on a second output is warned of, and taken off again; the first
 * output gets the safe travel. What is chosen becomes drafts.
 *
 * @param window the window
 */
async function chooseServos(window: Page): Promise<void> {
  await window.locator('[data-command-button="nav.wizard"]').click()
  await expect(window.locator('[data-step="plane_00q1_vtol_frame"]')).toBeVisible()
  await window.locator('[data-step="plane_01_servo_functions"]').click()
  const servos = window.getByTestId('plane-servos')
  await choose(servos.locator('[data-servo="function-9"]'), 'Motor1')
  await expect(servos.getByText(/Motor1 is on more than one output/u)).toBeVisible()
  await choose(servos.locator('[data-servo="function-9"]'), 'Disabled')
  await choose(servos.locator('[data-servo="travel-1"]'), 'Safe (1400 to 1600)')
  await window.screenshot({ path: `${SHOTS}plane-servos.png` })
  await servos.locator('[data-command-button="wizard.servos"]').click()
}

test('quadplane: the wizard sets its servo outputs', async () => {
  test.skip(ARDUPILOT === undefined, 'ArduPilot\'s simulator is not here')
  test.setTimeout(240_000)
  const simulator = await simulate(VEHICLES[2]!, 51)
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-sitl-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await connect(window, 6270)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/downloaded/u, { timeout: 60_000 })
    await chooseServos(window)
    await window.getByTestId('wizard-step').locator('[data-command-button="params.write"]').first().click()
    await confirm(window)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-nav-item="setup.servo-output"]').click()
    await window.screenshot({ path: `${SHOTS}plane-servo-output.png` })
    await expect(window.locator('[data-param="SERVO1_MIN"]')).toContainText('1400')
    await expect(window.getByText(/Reboot the vehicle/u)).toHaveCount(0)
  } finally {
    await app.close()
    simulator.kill()
  }
})
