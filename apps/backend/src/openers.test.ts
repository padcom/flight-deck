// The openers against real sockets on this computer and serialport's mock binding: UDP listening on every interface, UDP
// sending first to a vehicle that waits for a ground station, TCP, a serial port, and the simulator's.
import { createSocket } from 'node:dgram'
import { type AddressInfo, createServer } from 'node:net'
import type { LinkState } from '@flight-deck/contract'
import {
  Heartbeat, MavLinkConnection, MavLinkProtocolV2, MavType, MemoryStream,
} from '@flight-deck/mavlink'
import { UdpStream, bind } from '@flight-deck/transports'
import { SerialPortMock } from 'serialport'
import { afterEach, expect, it } from 'vitest'
import { VehicleLink } from './link'
import { openerWith } from './openers'

/**
 * No simulator: these tests open the others.
 *
 * @returns a refusal
 */
function noSim(): Promise<never> {
  return Promise.reject(new Error('no simulator'))
}

afterEach(() => {
  SerialPortMock.binding.reset()
})

/**
 * A port of the socket.
 *
 * @param address what the socket says of its address
 * @returns the port
 */
function portOf(address: AddressInfo | string | null): number {
  return typeof address === 'object' && address !== null ? address.port : 0
}

it('listens for UDP on every interface by default, and answers whoever sent first', async () => {
  const stream = await openerWith(noSim)({ kind: 'udp', port: 0 }) as UdpStream
  expect(stream.socket.address().address).toBe('0.0.0.0')
  const vehicle = await bind(0)
  vehicle.send(Uint8Array.of(1, 2), stream.socket.address().port, '127.0.0.1')
  expect([...(await stream.read())!]).toEqual([1, 2])
  const reply = new Promise<number[]>(resolve => {
    vehicle.once('message', data => resolve([...data]))
  })
  await stream.write(Uint8Array.of(3))
  expect(await reply).toEqual([3])
  stream.close()
  vehicle.close()
})

it('listens for UDP on the address given', async () => {
  const stream = await openerWith(noSim)({ kind: 'udp', port: 0, host: '127.0.0.1' }) as UdpStream
  expect(stream.socket.address().address).toBe('127.0.0.1')
  stream.close()
})

it('connects over UDP to a vehicle that waits to hear a ground station first', async () => {
  const socket = await bind(0)
  const vehicle = new MavLinkConnection(new UdpStream(socket), { protocol: new MavLinkProtocolV2(1, 1) })
  void vehicle.run()
  vehicle.on(() => {
    void vehicle.send(Object.assign(new Heartbeat(), { type: MavType.QUADROTOR }))
  })
  const link = new VehicleLink(openerWith(noSim), { state: () => undefined, vehicle: () => undefined, message: () => undefined })
  const state = await link.connect({ kind: 'udpout', host: '127.0.0.1', port: portOf(socket.address()) })
  expect(state).toMatchObject<Partial<LinkState>>({ kind: 'connected', system: 1 })
  await link.disconnect()
  await vehicle.close()
})

it('connects over TCP', async () => {
  const server = createServer(conn => conn.end(Uint8Array.of(7)))
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const stream = await openerWith(noSim)({ kind: 'tcp', host: '127.0.0.1', port: portOf(server.address()) })
  expect([...(await stream.read())!]).toEqual([7])
  stream.close()
  server.close()
})

it('opens a serial port at its baud rate', async () => {
  SerialPortMock.binding.createPort('/dev/ttyACM0', { echo: true })
  const stream = await openerWith(noSim, { serialPort: SerialPortMock })({ kind: 'serial', path: '/dev/ttyACM0', baud: 57_600 })
  await stream.write(Uint8Array.of(9))
  expect([...(await stream.read())!]).toEqual([9])
  stream.close()
})

it('fails to open a serial port that is not there', async () => {
  const open = openerWith(noSim, { serialPort: SerialPortMock })
  await expect(open({ kind: 'serial', path: '/dev/cu.gone', baud: 115_200 })).rejects.toThrow(/does not exist/u)
})

it('opens the simulator\'s stream with the opener it was given', async () => {
  const [ours] = MemoryStream.pair()
  await expect(openerWith(() => Promise.resolve(ours))({ kind: 'sim' })).resolves.toBe(ours)
})

it('sends UDP out to the host and port given', async () => {
  const listener = createSocket('udp4')
  await new Promise<void>(resolve => {
    listener.bind(0, '127.0.0.1', resolve)
  })
  const stream = await openerWith(noSim)({ kind: 'udpout', host: '127.0.0.1', port: portOf(listener.address()) })
  const got = new Promise<number[]>(resolve => {
    listener.once('message', data => resolve([...data]))
  })
  await stream.write(Uint8Array.of(5))
  expect(await got).toEqual([5])
  stream.close()
  listener.close()
})
