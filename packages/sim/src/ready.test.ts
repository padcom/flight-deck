// Waiting for the vehicle to be up.
import { MavLinkConnection, MavLinkProtocolV2, MemoryStream, StatusText, delay } from '@flight-deck/mavlink'
import { UP_AFTER_MS, waitUntilUp } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot } from './simulator'

const VEHICLE = { system: 1, component: 1 }

/**
 * A STATUSTEXT.
 *
 * @param words its text
 * @returns the message
 */
function text(words: string): StatusText {
  const s = new StatusText()
  s.text = words

  return s
}

/**
 * A vehicle (a bare connection) and a ground station, both running.
 *
 * @param system the vehicle's system id
 * @returns the two
 */
function pair(system: number): { vehicle: MavLinkConnection, gcs: MavLinkConnection } {
  const [gcsEnd, vehicleEnd] = MemoryStream.pair()
  const vehicle = new MavLinkConnection(vehicleEnd, { protocol: new MavLinkProtocolV2(system, 1) })
  const gcs = new MavLinkConnection(gcsEnd)
  void gcs.run()
  void vehicle.run()

  return { vehicle, gcs }
}

it('is over when the vehicle says its AHRS is active (EKF3 or EKF2)', async () => {
  const { vehicle, gcs } = pair(1)
  const waiting = waitUntilUp(gcs, VEHICLE, { timeoutMs: 500 })
  await vehicle.send(text('AHRS: EKF3 active'))
  expect(await waiting).toBe(true)
  const again = waitUntilUp(gcs, VEHICLE, { timeoutMs: 500 })
  await vehicle.send(text('AHRS: EKF2 active'))
  expect(await again).toBe(true)
  gcs.close()
  vehicle.close()
})

it('is not over for DCM (the boot), another text, or another vehicle', async () => {
  const { vehicle, gcs } = pair(7)
  const waiting = waitUntilUp(gcs, VEHICLE, { timeoutMs: 120 })
  await vehicle.send(text('AHRS: DCM active'))
  await vehicle.send(text('ArduPilot Ready'))
  await vehicle.send(text('AHRS: EKF3 active')) // vehicle 7, not 1
  expect(await waiting).toBe(false)
  gcs.close()
  vehicle.close()
})

it('is over for a vehicle that has been up for long, though it never said so (the ground station came late)', async () => {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(simEnd)
  const gcs = new MavLinkConnection(gcsEnd)
  void gcs.run()
  sim.start(10)
  expect(await waitUntilUp(gcs, VEHICLE, { timeoutMs: 500, minUptimeMs: 40 })).toBe(true)
  // a vehicle that has just booted is not up by its uptime
  const fresh = await waitUntilUp(gcs, VEHICLE, { timeoutMs: 60, minUptimeMs: 100_000 })
  sim.stop()
  gcs.close()
  expect(fresh).toBe(false)
})

it('gives up at the end of its time, and as soon as it is aborted', async () => {
  const [gcsEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  void gcs.run()
  const stop = new AbortController()
  const waiting = waitUntilUp(gcs, VEHICLE, { timeoutMs: 5000, signal: stop.signal })
  await delay(20)
  stop.abort()
  expect(await waiting).toBe(false)
  expect(await waitUntilUp(gcs, VEHICLE, { timeoutMs: 30 })).toBe(false)
  gcs.close()
  expect(UP_AFTER_MS).toBe(10_000)
})
