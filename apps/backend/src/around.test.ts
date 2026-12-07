// What is around the vehicle, the passthrough to its GPS, and the moving base.
import type {
  ControlOutcome, MissionItem, MovingBaseState, PassthroughState, ProximityReading, VehicleState,
} from '@flight-deck/contract'
import { DistanceSensor, MavLinkConnection, MemoryStream, ObstacleDistance, SerialControl } from '@flight-deck/mavlink'
import { afterEach, expect, it, vi } from 'vitest'
import { unknownState } from './firmware.testdata'
import { MovingBase } from './movingBase'
import { sentence } from './nmea'
import { Passthrough } from './passthrough'
import { Proximity } from './proximity'

const ends: (() => unknown)[] = []

afterEach(() => ends.splice(0).forEach(end => end()))

/**
 * A link with a vehicle.
 *
 * @returns the link, its vehicle's state and the vehicle's end
 */
function linked() {
  const [near, far] = MemoryStream.pair()
  const [conn, vehicle] = [new MavLinkConnection(near), new MavLinkConnection(far)]
  vehicle.protocol.sysid = 1
  vehicle.protocol.compid = 1
  void conn.run()
  void vehicle.run()
  const state: { now: VehicleState } = { now: unknownState() }
  ends.push(() => near.close())

  return { link: { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => state.now }, vehicle, state }
}

it('tells what the sensors see around the vehicle', async () => {
  const { link, vehicle } = linked()
  const told: ProximityReading[][] = []
  const proximity = new Proximity(link, readings => told.push(readings))
  ends.push(() => proximity.look(false))
  proximity.look(true)
  const sensor = { minDistance: 10, maxDistance: 1000, currentDistance: 250, orientation: 2 }
  await vehicle.send(Object.assign(new DistanceSensor(), sensor))
  await vehicle.send(Object.assign(new DistanceSensor(), { ...sensor, orientation: 25 }))
  await vehicle.send(Object.assign(new DistanceSensor(), { ...sensor, orientation: 4, currentDistance: 1000 }))
  const distances = Array.from({ length: 72 }, (_, i) => (i < 2 ? 300 : 65_535))
  const scan = { distances, increment: 5, minDistance: 10, maxDistance: 1000, frame: 12, angleOffset: -5 }
  await vehicle.send(Object.assign(new ObstacleDistance(), scan))
  await vi.waitFor(() => expect(told.at(-1)).toEqual([
    { way: 90, width: 45, distance: 2.5, scan: false },
    { way: 'down', width: 45, distance: 2.5, scan: false },
    { way: 355, width: 5, distance: 3, scan: true },
    { way: 0, width: 5, distance: 3, scan: true },
  ]))
})

it('passes the GPS on to a program, until the vehicle is armed', async () => {
  const { link, vehicle, state } = linked()
  const [near, program] = MemoryStream.pair()
  const told: PassthroughState[] = []
  const passthrough = new Passthrough({ link, listen: () => Promise.resolve(near), tell: now => told.push(now) })
  ends.push(() => passthrough.stop())
  const asked: SerialControl[] = []
  vehicle.on(({ message }) => message instanceof SerialControl && asked.push(message))
  const setup = { device: 2, baud: 0, port: 5001 }
  expect(await passthrough.start(setup)).toEqual({ ok: true })
  expect(await passthrough.start(setup)).toMatchObject({ reasonKey: 'passthrough.reason.running' })
  await program.write(Uint8Array.of(1, 2, 3))
  await vi.waitFor(() => expect(asked.some(({ count, device }) => count === 3 && device === 2)).toBe(true))
  await vehicle.send(Object.assign(new SerialControl(), { device: 2, flags: 1, count: 2, data: [8, 9] }))
  expect(await program.read()).toEqual(Uint8Array.of(8, 9))
  state.now = { ...state.now, heartbeat: { type: 2, autopilot: 3, mode: 0, modeName: '', armed: true, systemStatus: 4, at: 0 } }
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ on: false, toVehicle: 3, fromVehicle: 2 }))
  expect(await passthrough.start(setup)).toMatchObject({ reasonKey: 'action.reason.armed' })
  await vi.waitFor(() => expect(asked.at(-1)!.flags).toBe(0))
})

it('shows where the base is, and keeps the rally point there', async () => {
  const [near, far] = MemoryStream.pair()
  const told: MovingBaseState[] = []
  const write = vi.fn<(items: MissionItem[]) => Promise<ControlOutcome>>(() => Promise.resolve({ ok: true }))
  const base = new MovingBase({
    ports: { open: () => Promise.resolve({ ok: true, stream: near, release: () => near.close() }) },
    write, tell: state => told.push(state), every: 10,
  })
  expect(await base.start({ path: 'a', baud: 9600, rally: true, alt: 0 })).toMatchObject({ ok: false })
  await base.start({ path: 'a', baud: 9600, rally: true, alt: 40 })
  await far.write(new TextEncoder().encode(sentence('GPGGA,030405.60,5230.00000,N,02115.00000,E,1,10,1.0,120.00,M,0.0,M,,')))
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ on: true, place: { lat: 52.5, lon: 21.25 }, rally: { ok: true } }))
  expect(write.mock.calls).toEqual([[[expect.objectContaining({ command: 5100, x: 525_000_000, y: 212_500_000, z: 40 })]]])
  far.close()
  await vi.waitFor(() => expect(told.at(-1)).toMatchObject({ on: false, place: null }))
})
