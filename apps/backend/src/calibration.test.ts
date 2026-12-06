// The calibration requests against the simulator (packages/sim simcal.ts and simcompass.ts answer them as ArduPilot does).
import type { AccelCalState, CompassCalState, Events, Requests } from '@flight-deck/contract'
import { type Client, createClient, portPair } from '@flight-deck/ipc'
import { MemoryStream, delay } from '@flight-deck/mavlink'
import { SimulatedAutopilot } from '@flight-deck/sim'
import { expect, it } from 'vitest'
import { startBackend } from './backend'

/** A backend over a simulator the test reaches, and what the UI heard. */
interface Rig {
  /** The UI's client. */
  client: Client<Requests, Events>
  /** The simulator (once connected). */
  sim: () => SimulatedAutopilot
  /** The accelerometer calibration's events. */
  accel: AccelCalState[]
  /** The compass calibration's events. */
  compass: CompassCalState[]
}

/**
 * A backend over a fast simulator, disarmed, connected.
 *
 * @param silenceMs how long the calibrations wait for the vehicle
 * @returns the rig
 */
async function rig(silenceMs = 2000): Promise<Rig> {
  const [uiPort, backendPort] = portPair()
  const made: { sim: SimulatedAutopilot | null } = { sim: null }
  startBackend(backendPort, { version: '0', platform: 'test', arch: 'test' }, {
    openSim: () => {
      const [ours, theirs] = MemoryStream.pair()
      const sim = new SimulatedAutopilot(theirs)
      Object.assign(sim.calibration, { repeatMs: 20, takesMs: 10 })
      Object.assign(sim.compass, { progressMs: 10, stepPct: 25 })
      sim.control.armedSet = 0
      sim.start(20)
      made.sim = sim

      return Promise.resolve(ours)
    },
    calibration: { accelSilenceMs: silenceMs, compassSilenceMs: silenceMs },
  })
  const client = createClient<Requests, Events>(uiPort)
  const r: Rig = { client, sim: () => made.sim!, accel: [], compass: [] }
  client.on('cal.accel', s => r.accel.push(s))
  client.on('cal.compass', s => r.compass.push(s))
  await client.request('link.connect', { kind: 'sim' })

  return r
}

/**
 * Waits until a condition holds.
 *
 * @param holds the condition
 * @param timeoutMs how long at most
 */
async function until(holds: () => boolean | Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const end = Date.now() + timeoutMs
  // eslint-disable-next-line no-await-in-loop -- polling
  for (let held = await holds(); !held; held = await holds()) {
    if (Date.now() > end) {
      throw new Error('timed out')
    }
    // eslint-disable-next-line no-await-in-loop -- polling
    await delay(5)
  }
}

/**
 * Places the vehicle in the positions the simulator asks for, one after the other.
 *
 * @param r the rig
 * @param count how many
 */
async function placeAll(r: Rig, count = 6): Promise<void> {
  for (let i = 0; i < count; i++) {
    // eslint-disable-next-line no-await-in-loop -- one position after the other
    await until(async () => (await r.client.request('cal.accel.state')).phase === 'place')
    // eslint-disable-next-line no-await-in-loop -- one position after the other
    expect(await r.client.request('cal.accel.next')).toEqual({ ok: true })
  }
}

it('runs the accelerometer calibration through the six positions the vehicle asks for, to success', async () => {
  const r = await rig()
  expect(await r.client.request('cal.accel.start')).toEqual({ ok: true })
  await placeAll(r)
  await until(async () => (await r.client.request('cal.accel.state')).phase === 'success')
  expect(await r.client.request('cal.accel.state')).toEqual({ phase: 'success', position: null, done: [1, 2, 3, 4, 5, 6] })
  expect(r.sim().calibration.confirmed).toEqual([1, 2, 3, 4, 5, 6])
  expect(r.accel.find(s => s.phase !== 'idle')).toEqual({ phase: 'starting', position: null, done: [] })
  expect(r.accel.filter(s => s.phase === 'place').map(s => s.position)).toEqual([1, 2, 3, 4, 5, 6])
  await r.client.request('link.disconnect')
})

it('says the accelerometer calibration failed when the vehicle says so, and when it asks for nothing', async () => {
  const r = await rig(300)
  r.sim().calibration.failAt = 2
  await r.client.request('cal.accel.start')
  await placeAll(r, 2)
  await until(async () => (await r.client.request('cal.accel.state')).phase === 'failed')
  expect(await r.client.request('cal.accel.state'))
    .toEqual({ phase: 'failed', position: null, done: [1, 2], reasonKey: 'cal.reason.accelFailed' })
  r.sim().calibration.silent = true
  await r.client.request('cal.accel.start')
  await until(async () => (await r.client.request('cal.accel.state')).phase === 'failed')
  expect(await r.client.request('cal.accel.state')).toMatchObject({ reasonKey: 'cal.reason.silent' })
  await r.client.request('link.disconnect')
})

it('refuses a confirmation nothing asked for, and stops following a calibration that is cancelled', async () => {
  const r = await rig()
  expect(await r.client.request('cal.accel.next')).toEqual({ ok: false, reasonKey: 'cal.reason.notAsked' })
  await r.client.request('cal.accel.start')
  await until(async () => (await r.client.request('cal.accel.state')).phase === 'place')
  expect(await r.client.request('cal.accel.cancel')).toEqual({ ok: true })
  expect(await r.client.request('cal.accel.state')).toEqual({ phase: 'idle', position: null, done: [] })
  expect(await r.client.request('cal.accel.next')).toEqual({ ok: false, reasonKey: 'cal.reason.notAsked' })
  await r.client.request('link.disconnect')
})

it('runs one calibration at a time, none while armed nor without a vehicle', async () => {
  const r = await rig()
  await r.client.request('cal.accel.start')
  expect(await r.client.request('cal.compass.start')).toEqual({ ok: false, reasonKey: 'cal.reason.busy' })
  expect(await r.client.request('cal.accel.level')).toEqual({ ok: false, reasonKey: 'cal.reason.busy' })
  expect(await r.client.request('vehicle.reboot')).toEqual({ ok: false, reasonKey: 'cal.reason.busy' })
  await r.client.request('cal.accel.cancel')
  r.sim().control.armedSet = 1
  await until(async () => (await r.client.request('vehicle.state')).heartbeat?.armed === true)
  expect(await r.client.request('cal.compass.start')).toEqual({ ok: false, reasonKey: 'cal.reason.armed' })
  await r.client.request('link.disconnect')
  expect(await r.client.request('cal.accel.start')).toEqual({ ok: false, reasonKey: 'vehicle.notConnected' })
})

it('calibrates the level and the simple accelerometer calibration, and reboots the vehicle', async () => {
  const r = await rig()
  expect(await r.client.request('cal.accel.level')).toEqual({ ok: true })
  expect(await r.client.request('cal.accel.simple')).toEqual({ ok: true })
  expect([r.sim().calibration.levelRuns, r.sim().calibration.simpleRuns]).toEqual([1, 1])
  expect(await r.client.request('vehicle.reboot')).toEqual({ ok: true })
  await until(() => r.sim().reboots === 1)
  await r.client.request('link.disconnect')
})

it('runs the compass calibration to the reports of both compasses, and accepts them', async () => {
  const r = await rig()
  expect(await r.client.request('cal.compass.start')).toEqual({ ok: true })
  await until(async () => (await r.client.request('cal.compass.state')).phase === 'reported')
  const reported = await r.client.request('cal.compass.state')
  expect(reported.compasses.map(c => [c.id, c.pct, c.report?.ok, c.report?.status])).toEqual([
    [0, 100, true, 'SUCCESS'], [1, 100, true, 'SUCCESS'],
  ])
  expect(r.compass.some(s => s.phase === 'running' && s.compasses.some(c => c.pct > 0 && c.pct < 100))).toBe(true)
  expect(await r.client.request('cal.compass.accept')).toEqual({ ok: true })
  expect(await r.client.request('cal.compass.state')).toMatchObject({ phase: 'accepted' })
  expect([r.sim().compass.accepts, r.sim().compass.saved(0), r.sim().compass.saved(1)]).toEqual([1, true, true])
  await r.client.request('link.disconnect')
})

it('cancels a compass calibration on the vehicle, and when the link drops', async () => {
  const r = await rig()
  await r.client.request('cal.compass.start')
  await until(() => r.compass.length > 1)
  expect(await r.client.request('cal.compass.cancel')).toEqual({ ok: true })
  expect(await r.client.request('cal.compass.state')).toEqual({ phase: 'idle', compasses: [] })
  expect(r.sim().compass.cancels).toBe(1)
  expect(await r.client.request('cal.compass.accept')).toEqual({ ok: false, reasonKey: 'cal.reason.notReported' })
  await r.client.request('cal.compass.start')
  await r.client.request('link.disconnect')
  expect(await r.client.request('cal.compass.state')).toEqual({ phase: 'idle', compasses: [] })
})

it('says why the vehicle refused a compass calibration', async () => {
  const r = await rig()
  r.sim().compass.refuse = true
  expect(await r.client.request('cal.compass.start'))
    .toEqual({ ok: false, reasonKey: 'vehicle.refused', reasonParams: { result: 'FAILED' } })
  expect(await r.client.request('cal.compass.state')).toMatchObject({ phase: 'failed', reasonKey: 'cal.reason.notStarted' })
  await r.client.request('link.disconnect')
})
