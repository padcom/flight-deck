// The lines of Flight Data's map.
import { expect, it } from 'vitest'
import { unknownVehicle } from '../backend/vehicle'
import { heard } from '../commands/testing'
import { destinationOf, directionsOf, footprint, legendOf, turnOf } from './lines'

const POSITION = { lat: 0, lon: 0, altMsl: 0, altRel: 30, vn: 0, ve: 10, vd: 0, heading: 80, at: 0 }

it('has the directions that are known', () => {
  const s = { ...heard(true), position: POSITION, values: { navBearing: 85, wpBearing: 95 } }
  expect(Object.fromEntries(directionsOf(s).map(({ name, degrees }) => [name, Math.round(degrees)])))
    .toEqual({ nav: 85, target: 95, course: 90, heading: 80 })
  expect(directionsOf(unknownVehicle())).toEqual([])
})

it('draws the turn of a plane to the side it banks', () => {
  const attitude = { roll: 30, pitch: 0, yaw: 90, rollSpeed: 0, pitchSpeed: 0, yawSpeed: 0, at: 0 }
  const s = { ...heard(true), position: POSITION, attitude }
  const flying = { ...s, hud: { airspeed: 10, groundspeed: 10, heading: 90, throttle: 50, alt: 0, climb: 0, at: 0 } }
  const way = turnOf(flying, true)
  expect(way[0]).toEqual({ lat: 0, lon: 0 })
  expect(way.at(-1)!.lat).toBeLessThan(0)
  expect(turnOf({ ...flying, attitude: { ...s.attitude, roll: -30 } }, true).at(-1)!.lat).toBeGreaterThan(0)
  expect(turnOf(flying, false)).toEqual([])
})

it('says where a vehicle in GUIDED was sent', () => {
  const s = heard(true, 4)
  const guided = { ...s, heartbeat: { ...s.heartbeat!, modeName: 'GUIDED' }, values: { targetLat: 1, targetLon: 2 } }
  expect(destinationOf(guided)).toEqual({ lat: 1, lon: 2 })
  expect(destinationOf({ ...guided, heartbeat: { ...guided.heartbeat, armed: false } })).toBeNull()
})

it('knows what a picture shows', () => {
  const corners = footprint({ lat: 0, lon: 0, alt: 100, yaw: 90 }, [90, 53.13])
  expect(corners.map(({ lat, lon }) => [Math.round(lat * 111_320), Math.round(lon * 111_320)]))
    .toEqual([[100, 50], [-100, 50], [-100, -50], [100, -50]])
})

it('lists in the legend what is drawn', () => {
  const none = { plane: false, reach: false, range: false }
  const s = { ...heard(true), position: POSITION, values: { navBearing: 85, wpBearing: 95 } }
  expect(legendOf(s, none)).toEqual(['heading', 'course', 'nav', 'target'])
  expect(legendOf({ ...s, position: { ...POSITION, ve: 0 } }, { ...none, reach: true, range: true }))
    .toEqual(['heading', 'nav', 'target', 'reach', 'range'])
  expect(legendOf(unknownVehicle(), none)).toEqual([])
  const guided = { ...s, heartbeat: { ...s.heartbeat!, modeName: 'GUIDED' }, values: { targetLat: 1, targetLon: 2 } }
  expect(legendOf(guided, none)).toContain('destination')
})
