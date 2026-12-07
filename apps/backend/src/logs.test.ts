// The log that is open, and the logs on the (simulated) vehicle.
import { MemoryStream, MavLinkConnection } from '@flight-deck/mavlink'
import { SimulatedAutopilot } from '@flight-deck/sim'
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { unknownState } from './firmware.testdata'
import { Logs } from './logs'
import { VehicleLogs } from './vehicleLogs'

/**
 * A small log.
 *
 * @returns its bytes
 */
function small(): Uint8Array {
  const e = new DfEncoder()
  e.define(1, 'ATT', 'Qf', 'TimeUS,Roll')
  e.define(2, 'MSG', 'QZ', 'TimeUS,Message')
  e.add(2, [0, 0], ['', 'Hello'])
  Array.from({ length: 50 }, (_, i) => e.add(1, [i * 1e5, i], []))

  return e.bytes()
}

it('opens a log, graphs it, and gives its rows and files', async () => {
  const logs = new Logs()
  expect(logs.graph('ATT.Roll', 0, 9)).toMatchObject({ reasonKey: 'logs.reason.none' })
  expect(await logs.load('a.bin', small())).toMatchObject({
    ok: true, log: { seconds: 4.9, tables: [{ name: 'ATT', count: 50 }, { name: 'MSG' }], texts: [{ text: 'Hello' }] },
  })
  expect(logs.graph('ATT.Roll * 2', 1, 2)).toMatchObject({ ok: true })
  expect(logs.graph('ATT.Roll *', 1, 2)).toMatchObject({ reasonKey: 'logs.reason.syntax' })
  expect(logs.rows('ATT', 48, 100)).toEqual([['4.800', '4800000', '48'], ['4.900', '4900000', '49']])
  expect(logs.export({ to: 'csv', table: 'ATT' })).toMatchObject({ ok: true })
  expect(await logs.load('b.bin', new Uint8Array(100))).toMatchObject({ reasonKey: 'logs.reason.notLog' })
  logs.close()
  expect(logs.export({ to: 'kml' })).toMatchObject({ reasonKey: 'logs.reason.none' })
})

/**
 * The logs of a simulated vehicle.
 *
 * @param armed whether it is said to be armed
 * @returns the logs, and the vehicle
 */
function rig(armed = false) {
  const [near, far] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(far)
  const conn = new MavLinkConnection(near)
  void conn.run()
  void sim.start()
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(armed) }

  return { sim, logs: new VehicleLogs(link, () => undefined) }
}

it('lists and downloads the logs on the vehicle, and erases them', async () => {
  const { sim, logs } = rig()
  sim.addLog(1, small(), 1_700_000_000)
  const list = await logs.list()
  expect(list).toEqual({ ok: true, logs: [{ id: 1, size: small().length, time: 1_700_000_000 }] })
  expect(await logs.download(1, small().length)).toEqual({ ok: true, data: small() })
  expect(await logs.erase()).toEqual({ ok: true })
  expect(await logs.list()).toEqual({ ok: true, logs: [] })
  sim.stop()
})

it('does nothing with them while armed', async () => {
  const { sim, logs } = rig(true)
  expect(await logs.list()).toMatchObject({ reasonKey: 'logs.reason.armed' })
  sim.stop()
})
