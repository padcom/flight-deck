// The compass/motor calibration against a simulated vehicle that, as ArduCopter, runs it until a COMMAND_ACK comes.
import {
  CommandAck, CommandLong, CompassMotStatus, MavCmd, MavLinkConnection, MavLinkProtocolV2, MavResult, MemoryStream,
} from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { CompassMot } from './compassMot'
import { unknownState } from './firmware.testdata'

const WAITS = { answer: 60, between: 10, quiet: 50, stop: 300, most: 10_000 }

const STATUS = Object.assign(new CompassMotStatus(), { throttle: 255, current: 7, interference: 12, CompensationX: 1 })

/** How the vehicle is. */
interface Rig { result?: number | null, armed?: boolean, deaf?: boolean, most?: number }

/**
 * A calibration of a vehicle.
 *
 * @param how how it is: what it answers (null: nothing), armed, deaf to the stop, and the most it may run
 * @returns the calibration, whether the vehicle runs it, and the connection
 */
function rig(how: Rig = {}) {
  const defaults = { result: MavResult.ACCEPTED as number | null, armed: false, deaf: false, most: 9999 }
  const { result, armed, deaf, most } = { ...defaults, ...how }
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  const vehicle = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 1) })
  const sim = { running: false, starts: 0 }
  const timer = setInterval(() => void (sim.running && vehicle.send(STATUS)), 5)
  const start = (): void => {
    sim.starts += 1
    sim.running = [MavResult.ACCEPTED, null].includes(result)

    if (result !== null) {
      void vehicle.send(Object.assign(new CommandAck(), { command: MavCmd.PREFLIGHT_CALIBRATION, result }))
    }
  }
  vehicle.on(({ message }) => {
    if (message instanceof CommandLong) {
      start()
    } else if (message instanceof CommandAck) {
      sim.running = deaf
    }
  })
  void conn.run()
  void vehicle.run()
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(armed) }
  const mot = new CompassMot(link, () => undefined, { ...WAITS, most })

  return { mot, sim, conn, done: () => clearInterval(timer) }
}

it('follows the calibration, and stops it', async () => {
  const { mot, sim, done } = rig()
  expect(await mot.start()).toEqual({ ok: true })
  expect(await mot.start()).toMatchObject({ reasonKey: 'cal.reason.busy' })
  await vi.waitFor(() => expect(mot.state().samples.length).toBeGreaterThan(1))
  expect(mot.state()).toMatchObject({ phase: 'running', compensation: [1, 0, 0] })
  expect(mot.state().samples[0]).toEqual({ throttle: 25.5, current: 7, interference: 12 })
  expect(await mot.stop()).toEqual({ ok: true })
  expect([sim.running, mot.state().phase]).toEqual([false, 'done'])
  done()
})

it('starts nothing while armed, and takes a refusal', async () => {
  const armed = rig({ armed: true })
  expect(await armed.mot.start()).toEqual({ ok: false, reasonKey: 'cal.reason.armed' })
  expect(armed.sim.starts).toBe(0)
  armed.done()
  const refused = rig({ result: MavResult.TEMPORARILY_REJECTED })
  expect(await refused.mot.start()).toMatchObject({ ok: false, reasonKey: 'vehicle.refused' })
  expect(refused.mot.state().phase).toBe('idle')
  refused.done()
})

it('stops one whose start was not answered, after asking once', async () => {
  const { mot, sim, done } = rig({ result: null })
  expect(await mot.start()).toMatchObject({ ok: false })
  expect([sim.running, sim.starts]).toEqual([false, 1])
  done()
})

it('stops it when the link closes', async () => {
  const { mot, sim, conn, done } = rig()
  await mot.start()
  await conn.shutdown()
  await vi.waitFor(() => expect(sim.running).toBe(false))
  expect(mot.state().phase).toBe('done')
  done()
})

it('stops it by itself after a time', async () => {
  const { mot, sim, done } = rig({ most: 60 })
  await mot.start()
  await vi.waitFor(() => expect(mot.state().phase).toBe('done'))
  expect(sim.running).toBe(false)
  done()
})

it('says so when the vehicle does not stop', async () => {
  const { mot, done } = rig({ deaf: true })
  await mot.start()
  expect(await mot.stop()).toEqual({ ok: false, reasonKey: 'compassmot.reason.notStopped' })
  expect(mot.state().phase).toBe('running')
  done()
})
