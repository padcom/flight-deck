// Looking for a vehicle.
import type { LinkTarget } from '@flight-deck/contract'
import { Heartbeat, MavLinkConnection, MavLinkProtocolV2, MavType, MemoryStream } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { findVehicle } from './find'

const PORTS = [{ path: '/dev/own' }, { path: '/dev/silent', vendorId: '1' }, { path: '/dev/vehicle', vendorId: '2' }]

/** Where the vehicle is. */
const VEHICLE = { kind: 'serial', path: '/dev/vehicle', baud: 57_600 } as const

/** What was opened. */
const opened: string[] = []

/**
 * A port whose vehicle is at 57600.
 *
 * @param target the port
 * @returns its stream
 */
function open(target: LinkTarget): Promise<MemoryStream> {
  const [near, far] = MemoryStream.pair()
  opened.push(JSON.stringify(target))

  if (JSON.stringify(target) === JSON.stringify(VEHICLE)) {
    const vehicle = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 1) })
    void vehicle.send(Object.assign(new Heartbeat(), { type: MavType.QUADROTOR, autopilot: 3 }))
  }

  return Promise.resolve(near)
}

/**
 * A network that tells of nothing.
 *
 * @returns no links
 */
const none = (): Promise<LinkTarget[]> => Promise.resolve([])

it('finds the port and the speed of a vehicle', async () => {
  expect(await findVehicle(open, PORTS, 30, none)).toEqual(VEHICLE)
  expect(await findVehicle(open, PORTS.slice(0, 2), 10, none)).toBeNull()
  expect(opened.some(one => one.includes('/dev/own'))).toBe(false)
})

it('finds one the network tells of', async () => {
  const network = (): Promise<LinkTarget[]> => Promise.resolve([{ kind: 'tcp', host: 'silent', port: 1 }, VEHICLE])
  expect(await findVehicle(open, [], 30, network)).toEqual(VEHICLE)
})
