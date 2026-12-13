// The vehicle's Remote ID.
import type { RemoteIdSetup, RemoteIdState } from '@flight-deck/contract'
import {
  MavLinkConnection, type MavLinkData, MemoryStream, OpenDroneIdArmStatus, OpenDroneIdBasicId, OpenDroneIdOperatorId,
  OpenDroneIdSelfId, OpenDroneIdSystem,
} from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { sentence } from './nmea'
import { RemoteId, sentOperatorId } from './remoteId'

const SETUP: RemoteIdSetup = {
  idType: 1, id: 'SERIAL-1', uaType: 2, operatorId: 'OP-1', description: 'Test', euCategory: 0, euClass: 0,
  operator: { kind: 'fixed', lat: 52.5, lon: 21.25, alt: 140 },
}

/**
 * A vehicle with a transmitter, and the Remote ID that tells it.
 *
 * @returns them, what the vehicle heard, and the GPS's port
 */
function rig() {
  const [near, far] = MemoryStream.pair()
  const [conn, vehicle] = [new MavLinkConnection(near), new MavLinkConnection(far)]
  const heard: MavLinkData[] = []
  vehicle.on(({ message }) => message && heard.push(message))
  void conn.run()
  void vehicle.run()
  const [gps, serial] = MemoryStream.pair()
  const states: RemoteIdState[] = []
  const remoteId = new RemoteId({
    link: { connection: () => ({ conn, target: { system: vehicle.protocol.sysid, component: 1 } }) } as never,
    ports: { open: () => Promise.resolve({ ok: true, stream: serial, release: () => serial.close() }) } as never,
    tell: state => states.push(state), every: 5,
  })
  const last = <T extends MavLinkData>(kind: new () => T): T | undefined => (
    heard.findLast(message => message instanceof kind) as T | undefined)

  return { remoteId, vehicle, heard, last, states, gps }
}

it('tells the transmitter who flies and where they are, and hears whether it may be armed', async () => {
  const { remoteId, vehicle, last, states, heard } = rig()
  expect(await remoteId.start(SETUP)).toEqual({ ok: true })
  expect(await remoteId.start(SETUP)).toMatchObject({ ok: false })
  await vi.waitFor(() => expect(last(OpenDroneIdSystem)).toMatchObject({
    operatorLatitude: 525_000_000, operatorLongitude: 212_500_000, operatorAltitudeGeo: 140, operatorLocationType: 2,
    targetSystem: vehicle.protocol.sysid,
  }))
  await vi.waitFor(() => expect([last(OpenDroneIdBasicId), last(OpenDroneIdOperatorId)]).not.toContain(undefined))
  expect(String.fromCodePoint(...last(OpenDroneIdBasicId)!.uasId).replaceAll('\0', '')).toBe('SERIAL-1')
  expect(last(OpenDroneIdOperatorId)!.operatorId).toBe('OP-1')
  await vehicle.send(Object.assign(new OpenDroneIdArmStatus(), { status: 1, error: 'no GPS' }))
  await vi.waitFor(() => expect(states.at(-1)!.arm).toEqual({ good: false, error: 'no GPS' }))
  expect(remoteId.declare(true)).toEqual({ ok: true })
  await vi.waitFor(() => expect(last(OpenDroneIdSelfId)).toMatchObject({ descriptionType: 1, description: 'Pilot emergency' }))
  remoteId.stop()
  expect(remoteId.declare(true)).toMatchObject({ ok: false })
  await new Promise(resolve => {
    setTimeout(resolve, 30)
  })
  const count = heard.length
  await new Promise(resolve => {
    setTimeout(resolve, 60)
  })
  expect(heard).toHaveLength(count)
})

it('gives no place until the GPS knows one, nor when it knows none any more', async () => {
  const { remoteId, last, states, gps } = rig()
  await remoteId.start({ ...SETUP, operator: { kind: 'gps', path: 'x', baud: 9600 } })
  await vi.waitFor(() => expect(last(OpenDroneIdSelfId)).toBeDefined())
  expect(last(OpenDroneIdSystem)).toBeUndefined()
  const say = (text: string) => gps.write(new TextEncoder().encode(sentence(text)))
  await say('GPGGA,030405.60,5230.00000,N,02115.00000,E,1,10,1.0,120.00,M,30.5,M,,')
  await vi.waitFor(() => expect(last(OpenDroneIdSystem)).toMatchObject({
    operatorLatitude: 525_000_000, operatorLocationType: 1,
  }))
  expect(last(OpenDroneIdSystem)!.operatorAltitudeGeo).toBeCloseTo(150.5)
  await say('GPGGA,030405.60,,,,,0,,,,,,,,')
  await vi.waitFor(() => expect(states.at(-1)!.place).toBeNull())
  remoteId.stop()
})

it('takes no text that does not fit', async () => {
  const { remoteId } = rig()
  expect(await remoteId.start({ ...SETUP, id: 'x'.repeat(21) })).toMatchObject({ reasonKey: 'remoteId.reason.text' })
  expect(await remoteId.start({ ...SETUP, description: 'Zażółć' })).toMatchObject({ reasonKey: 'remoteId.reason.text' })
})

it('sends an EU or UK operator id without its private key, and any other as it is', () => {
  expect(sentOperatorId('GBR87astrdge12k8-xyz')).toBe('GBR87astrdge12k8')
  expect(sentOperatorId(' FIN87astrdge12k8xyz ')).toBe('FIN87astrdge12k8')
  expect(sentOperatorId('GBR87astrdge12k8')).toBe('GBR87astrdge12k8')
  expect(sentOperatorId('OP-1')).toBe('OP-1')
})

it('never tells the transmitter the private key', async () => {
  const { remoteId, last } = rig()
  await remoteId.start({ ...SETUP, operatorId: 'GBR87astrdge12k8-xyz' })
  await vi.waitFor(() => expect(last(OpenDroneIdOperatorId)?.operatorId).toBe('GBR87astrdge12k8'))
  remoteId.stop()
})
