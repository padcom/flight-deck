// The tools of the link: its messages, what is sent on, signing, and following a GPS.
import { type FollowState, type HeardMessage, NMEA_SENTENCES, type Output, type VehicleState } from '@flight-deck/contract'
import { Attitude, Heartbeat, MavLinkConnection, MemoryStream } from '@flight-deck/mavlink'
import { afterEach, expect, it, vi } from 'vitest'
import { unknownState } from './firmware.testdata'
import { Follow } from './follow'
import { Inspector } from './inspector'
import { useSigning } from './linkSigning'
import { COT, cotOf, cotSetup, nmeaOf, nmeaSetup, placeOfLine, sentence } from './nmea'
import { Outputs } from './outputs'

const AT: VehicleState = {
  ...unknownState(),
  position: { lat: 52.5, lon: -21.25, altMsl: 120, altRel: 20, vn: 3, ve: 4, vd: 0, heading: 90, at: 0 },
}
const NOW = new Date('2026-01-02T03:04:05.600Z')
const ends: (() => unknown)[] = []

afterEach(() => ends.splice(0).forEach(end => end()))

/**
 * A link with a vehicle.
 *
 * @returns the link, and the vehicle's end
 */
function linked() {
  const [near, far] = MemoryStream.pair()
  const [conn, vehicle] = [new MavLinkConnection(near), new MavLinkConnection(far)]
  void conn.run()
  ends.push(() => near.close())

  return { link: { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => AT }, vehicle, conn }
}

it('tells the messages of the link', async () => {
  const { link, vehicle } = linked()
  const told: HeardMessage[][] = []
  const inspector = new Inspector(link, messages => told.push(messages))
  ends.push(() => inspector.look(false))
  inspector.look(true)
  await vehicle.send(Object.assign(new Attitude(), { roll: 0.123456789 }))
  await vehicle.send(new Heartbeat())
  await vehicle.send(new Heartbeat())
  await vi.waitFor(() => expect(told.at(-1)).toMatchObject([{ name: 'ATTITUDE', count: 1 }, { name: 'HEARTBEAT', count: 2 }]))
  expect(told.at(-1)![0]!.fields).toContainEqual(['roll', '0.1234568', 'rad'])
  expect(told.at(-1)![1]!.hz).toBeGreaterThan(1)
  await link.connection().conn.send(new Heartbeat())
  await vi.waitFor(() => expect(told.at(-1)![2]).toMatchObject({ name: 'HEARTBEAT', sent: true, count: 1 }))
})

it('sends the link on, and what comes back only if it may', async () => {
  const { link, vehicle, conn } = linked()
  const others: MemoryStream[] = []
  const told: Output[][] = []
  const outputs = new Outputs({
    link, tell: list => told.push(list), open: () => {
      const [near, far] = MemoryStream.pair()
      others.push(far)

      return Promise.resolve(near)
    },
  })
  const target = { kind: 'udpout', host: 'a', port: 1 } as const
  await outputs.start({ what: 'mavlink', target, control: false })
  await outputs.start({ what: 'mavlink', target, control: true })
  ends.push(() => [1, 2].map(id => outputs.stop(id)))
  const written = vi.spyOn(conn.stream, 'write')
  await vehicle.send(new Heartbeat())
  expect((await others[0]!.read())!.length).toBeGreaterThan(10)
  await others[0]!.write(Uint8Array.of(1))
  await others[1]!.write(Uint8Array.of(2))
  await vi.waitFor(() => expect(written.mock.calls).toEqual([[Uint8Array.of(2)]]))
  others[0]!.close()
  await vi.waitFor(() => expect(told.at(-1)![0]!.error).toBe('closed'), 3000)
  await vi.waitFor(() => expect(others).toHaveLength(3), 5000)
  await vi.waitFor(() => expect(told.at(-1)![0]!.error).toBeNull(), 3000)
  await vehicle.send(new Heartbeat())
  expect((await others[2]!.read())!.length).toBeGreaterThan(10)
}, 15_000)

it('says where the vehicle is as a GPS and for ATAK', () => {
  const said = nmeaOf(AT, NOW)
  expect(said).toContain('$GPGGA,030405.60,5230.00000,N,02115.00000,W,1,10,1.0,120.00,M,0.0,M,,*')
  expect(said).toContain('$GPRMC,030405.60,A,5230.00000,N,02115.00000,W,9.72,53.1,020126,,*')
  expect(placeOfLine(said.split('\n')[0]!)).toEqual({ lat: 52.5, lon: -21.25 })
  expect(placeOfLine(sentence('GPGGA,1,,,,,0,,,,,,,,').trim())).toBeNull()
  expect(placeOfLine('$GPGGA,1,5230.0,N,02115.0,W,1*00')).toBeUndefined()
  expect(cotOf(AT, 3, NOW)).toMatch(/uid="FlightDeck-3".*stale="2026-01-02T03:04:15.600Z".*lat="52.5000000"/u)
  const named = cotSetup({ callsign: ' A&B ', type: '"', seconds: 0 })
  expect(named).toEqual({ callsign: 'A&B', type: COT.type, seconds: 1 })
  expect(cotOf(AT, 3, NOW, { ...named, type: 'a-f-A-C-F' })).toMatch(/type="a-f-A-C-F".*callsign="A&amp;B"/u)
  const more = nmeaOf({ ...AT, attitude: { roll: 1, pitch: -2, yaw: 30 } as never }, NOW, {
    sentences: NMEA_SENTENCES, hz: 1,
  }).split('\r\n').map(line => line.slice(1, 6))
  expect(more).toEqual(['GPGGA', 'GPRMC', 'GPGLL', 'GPHDG', 'GPVTG', 'GPRPY', ''])
  expect(nmeaSetup({ sentences: ['VTG', 'X' as never], hz: 0 })).toEqual({ sentences: ['VTG'], hz: 5 })
  expect([nmeaOf(unknownState(), NOW), cotOf(unknownState(), 1, NOW)]).toEqual(['', ''])
})

it('signs what is sent', () => {
  const { link, conn } = linked()
  expect(useSigning(link, 'secret')).toEqual({ ok: true })
  expect(conn.signing?.signOutgoing).toBe(true)
  useSigning(link, '')
  expect(conn.signing).toBeNull()
  expect(useSigning({ connection: () => null }, 'x')).toMatchObject({ ok: false })
})

it('follows a GPS only while it is armed and in GUIDED', async () => {
  const [near, far] = MemoryStream.pair()
  const heartbeat = { type: 2, autopilot: 3, mode: 5, modeName: '', armed: true, systemStatus: 4, at: 0 }
  const states: FollowState[] = []
  const go = vi.fn(() => Promise.resolve())
  const follow = new Follow({
    ports: { open: () => Promise.resolve({ ok: true, stream: near, release: () => near.close() }) },
    vehicle: () => ({ ...AT, heartbeat }), go, tell: state => states.push(state),
  })
  ends.push(() => follow.stop())
  await follow.start({ path: 'a', baud: 9600, alt: 15, hz: 100 })
  await far.write(new TextEncoder().encode(nmeaOf(AT, NOW)))
  await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ on: true, waiting: 'follow.waiting.guided' }))
  expect(go).not.toHaveBeenCalled()
  heartbeat.mode = 4
  await vi.waitFor(() => expect(go).toHaveBeenCalledWith(52.5, -21.25, 15))
  expect(await follow.start({ path: 'b', baud: 9600, alt: 15 })).toMatchObject({ ok: false })
  far.close()
  await vi.waitFor(() => expect(states.at(-1)?.on).toBe(false))
})
