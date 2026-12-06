// What Flight Data shows, from the vehicle's state and the time: the HUD's input, the map's marker and home, the Quick view and
// the link's words.
import type { VehicleState } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { unknownVehicle } from '../backend/vehicle'
import {
  homeOf, hudFrameOf, hudInputOf, linkKey, linkParams, mapFrameOf, metresBetween, positionOf, quickValues, severityOf, targetText,
  vehicleChoice,
} from './model'

/** A vehicle heard from at 1000 ms, in flight. */
const FLYING: VehicleState = {
  heartbeat: { type: 2, autopilot: 3, mode: 5, modeName: 'LOITER', armed: true, systemStatus: 4, at: 1000 },
  attitude: { roll: 5, pitch: -2, yaw: 90, rollSpeed: 0, pitchSpeed: 0, yawSpeed: 0, at: 1000 },
  position: { lat: 52.2297, lon: 21.0122, altMsl: 130, altRel: 20, vn: 0, ve: 0, vd: 0, heading: null, at: 500 },
  hud: { airspeed: 0, groundspeed: 3.5, heading: 92, throttle: 40, climb: 0.2, at: 1000 },
  battery: { voltage: 12.4, current: 10, remaining: 80, at: 1000 },
  gps: { fix: 3, satellites: 14, hdop: 0.8, at: 1000 },
  home: { lat: 52.2297, lon: 21.0112, alt: 110, at: 100 },
  rc: null,
}

it('makes the HUD\'s input with the age of each group', () => {
  expect(hudInputOf(FLYING, 2000)).toEqual({
    heartbeatAgeMs: 1000,
    mode: 'LOITER',
    armed: true,
    attitude: { roll: 5, pitch: -2, ageMs: 1000 },
    speed: { groundspeed: 3.5, climb: 0.2, heading: 92, ageMs: 1000 },
    position: { relativeAltitude: 20, heading: undefined, ageMs: 1500 },
    battery: { remaining: 80, ageMs: 1000 },
  })
})

it('makes the HUD\'s input of a vehicle never heard from: silent, no groups', () => {
  expect(hudInputOf(unknownVehicle(), 2000)).toMatchObject({
    heartbeatAgeMs: Infinity, mode: '', armed: false, attitude: undefined, position: undefined,
  })
})

it('gives the map the position, with the heading from the attitude when the position has none, and home', () => {
  expect(positionOf(FLYING, 2000)).toEqual({ lat: 52.2297, lon: 21.0122, heading: 90, relativeAltitude: 20, ageMs: 1500 })
  expect(positionOf(unknownVehicle(), 2000)).toBeNull()
  expect(homeOf(FLYING)).toEqual({ lat: 52.2297, lon: 21.0112 })
  expect(homeOf(unknownVehicle())).toBeNull()
})

it('measures the distance between two places', () => {
  expect(metresBetween({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111_195, -1)
  expect(metresBetween(FLYING.position!, FLYING.home!)).toBeCloseTo(68, 0)
})

it('lists the Quick view\'s values in order, unknown ones undefined', () => {
  const values = quickValues(FLYING)
  expect(values.map(v => v.key)).toEqual([
    'flight.quick.latitude',
    'flight.quick.longitude',
    'flight.quick.altitude',
    'flight.quick.groundspeed',
    'flight.quick.climb',
    'flight.quick.toHome',
    'flight.quick.heading',
    'flight.quick.voltage',
    'flight.quick.battery',
    'flight.quick.satellites',
  ])
  expect(values.map(v => v.value).slice(0, 5)).toEqual([52.2297, 21.0122, 20, 3.5, 0.2])
  expect(values[0]?.decimals).toBe(6)
  expect(quickValues(unknownVehicle()).every(v => v.value === undefined)).toBe(true)
})

it('names the link and its target', () => {
  expect(linkKey({ kind: 'disconnected' })).toBe('flight.link.disconnected')
  expect(linkKey({ kind: 'connected', target: { kind: 'sim' }, system: 1 })).toBe('flight.link.connectedSim')
  expect(linkKey({ kind: 'failed', target: { kind: 'tcp', host: 'h', port: 1 }, error: 'x' })).toBe('flight.link.failed')
  const tcp = { kind: 'tcp', host: 'h', port: 1 } as const
  expect(linkKey({ kind: 'failed', target: tcp, error: 'x', ended: true })).toBe('flight.link.ended')
  expect(targetText({ kind: 'udp', port: 14_550 })).toBe('UDP :14550')
  expect(targetText({ kind: 'tcp', host: 'sitl', port: 5760 })).toBe('TCP sitl:5760')
  expect(targetText({ kind: 'udpout', host: '192.168.4.1', port: 14_550 })).toBe('UDP → 192.168.4.1:14550')
  expect(targetText({ kind: 'serial', path: '/dev/cu.usbmodem1101', baud: 115_200 })).toBe('/dev/cu.usbmodem1101 @ 115200')
  expect(linkParams({ kind: 'disconnected' })).toEqual({})
  expect(linkParams({ kind: 'connected', target: { kind: 'sim' }, system: 1 })).toEqual({ target: '', system: 1 })
  expect(linkParams({ kind: 'failed', target: { kind: 'udp', port: 1, host: 'a' }, error: 'gone' }))
    .toEqual({ target: 'UDP a:1', error: 'gone' })
  expect(linkParams({ kind: 'connecting', target: { kind: 'sim' } })).toEqual({ target: '' })
})

it('shows a message\'s severity by name, errors red and warnings amber', () => {
  expect(severityOf(0)).toEqual({ key: 'flight.severity.emergency', tone: 'error' })
  expect(severityOf(3)).toEqual({ key: 'flight.severity.error', tone: 'error' })
  expect(severityOf(4)).toEqual({ key: 'flight.severity.warning', tone: 'warn' })
  expect(severityOf(6)).toEqual({ key: 'flight.severity.info', tone: 'info' })
  expect(severityOf(7)).toEqual({ key: 'flight.severity.debug', tone: 'neutral' })
  expect(severityOf(42)).toEqual({ key: 'flight.severity.debug', tone: 'neutral' })
})

it('says a lost link with the vehicle, the target and the time it was last heard', () => {
  const since = new Date(2026, 11, 6, 14, 3, 27).getTime()
  const target = { kind: 'serial', path: '/dev/cu.usbmodem1101', baud: 115_200 } as const
  const lost = { kind: 'lost', target, system: 1, since } as const
  expect(linkKey(lost)).toBe('flight.link.lost')
  expect(linkParams(lost)).toEqual({ target: '/dev/cu.usbmodem1101 @ 115200', system: 1, since: '14:03:27' })
})

it('makes a vehicle\'s frame into what the HUD and the map draw at every animation frame', () => {
  const attitude = { roll: 4, pitch: -1, yaw: 270, rollSpeed: 0, pitchSpeed: 0, yawSpeed: 0, at: 1 }
  const position = { lat: 52, lon: 21, altMsl: 120, altRel: 20, vn: 0, ve: 0, vd: 0, heading: null, at: 1 }
  const hud = { airspeed: 6, groundspeed: 5, climb: 1, throttle: 40, heading: 90, at: 1 }
  const frame = { system: 1, seq: 7, at: 1, attitude, position, hud }
  expect(hudFrameOf(frame)).toEqual({ seq: 7, roll: 4, pitch: -1, heading: 90, speed: 5, altitude: 20 })
  expect(hudFrameOf({ ...frame, hud: null, position: null })).toEqual({
    seq: 7, roll: 4, pitch: -1, heading: 270, speed: undefined, altitude: undefined,
  })
  expect(hudFrameOf(null)).toBeNull()
  expect(mapFrameOf(frame)).toEqual({ seq: 7, lat: 52, lon: 21, heading: 270 })
  expect([mapFrameOf({ ...frame, position: null }), mapFrameOf(null)]).toEqual([null, null])
})

it('offers a vehicle by its system id, and says when it is not heard', () => {
  expect(vehicleChoice({ system: 2, type: 2, lost: false })).toEqual({ key: 'flight.vehicles.option', params: { system: 2 } })
  expect(vehicleChoice({ system: 3, type: 2, lost: true })).toEqual({ key: 'flight.vehicles.lost', params: { system: 3 } })
})
