// Whether the vehicle can still get home.
import { expect, it } from 'vitest'
import { distanceBetween, offsetPlace } from '@flight-deck/mission'
import { unknownVehicle } from '../backend/vehicle'
import { chargeLeft, homewardOf, isAway, isReturning, levelOf, reachOf, secondsOf } from './homeward'
import { averaged } from './homewardState'

const HOME = { lat: 50, lon: 20 }
const CALM = { speed: 10, pushed: false, wind: { from: 0, speed: 0 }, upDown: 0 }
const params = (values: Record<string, number>) => new Map(Object.entries(values).map(([name, value]) => [
  name, { name, value, type: 9, index: 0 } as never,
]))
const copter = (metres: number, values: Record<string, number> = { consumed: 1000 }, type = 2) => ({
  ...unknownVehicle(), values,
  heartbeat: { type, autopilot: 3, mode: 5, modeName: 'LOITER', armed: true, systemStatus: 4, at: 0 },
  position: { ...offsetPlace(HOME, metres, 90), altMsl: 120, altRel: 20, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 },
  home: { ...HOME, alt: 100, at: 0 }, battery: { voltage: 12, current: 18, remaining: null, at: 0 },
})
const CHARGE = { current: 18, reserve: 20 }
const PARAMS = { BATT_CAPACITY: 5000, WPNAV_SPEED: 1000, WPNAV_SPEED_DN: 200, RTL_ALT: 1500, LAND_SPEED: 50 }

it('is asked while the vehicle flies', () => {
  expect([isAway(copter(0)), isAway(unknownVehicle()), isAway(copter(0, {}, 12))]).toEqual([true, false, false])
  expect(isAway({ ...copter(0), heartbeat: { ...copter(0).heartbeat, systemStatus: 3 } })).toBe(false)
  expect([isReturning(copter(0)), isReturning({ ...copter(0), heartbeat: { ...copter(0).heartbeat, modeName: 'SMART_RTL' } })])
    .toEqual([false, true])
})

it('takes the wind into account', () => {
  const east = offsetPlace(HOME, 1000, 90)
  const from = (degrees: number, pushed: boolean) => ({ ...CALM, pushed, wind: { from: degrees, speed: 6 } })
  expect(secondsOf(CALM, HOME, east)).toBeCloseTo(100, 0)
  expect(secondsOf(from(90, false), HOME, east)).toBeCloseTo(250, 0)
  expect(secondsOf(from(270, false), HOME, east)).toBeCloseTo(100, 0)
  expect(secondsOf(from(270, true), HOME, east)).toBeCloseTo(62.5, 0)
  expect(secondsOf(from(0, false), HOME, east)).toBeCloseTo(125, 0)
  expect(secondsOf({ ...CALM, wind: { from: 90, speed: 12 } }, HOME, east)).toBe(Number.POSITIVE_INFINITY)
})

it('says how long it can stay: 3000 mAh at 18 A last 600 s, the way back takes 100 s, the landing 30 s', () => {
  const at = homewardOf(copter(1000), params(PARAMS), CHARGE, null)
  expect(at).toMatchObject({ level: 'fine' })
  expect((at as { seconds: number }).seconds).toBeCloseTo(463, -1)
  expect(homewardOf(copter(5000), params(PARAMS), CHARGE, null)).toMatchObject({ level: 'soon' })
  expect(homewardOf(copter(6500), params(PARAMS), CHARGE, null)).toMatchObject({ level: 'now', reach: [] })
  expect(homewardOf(copter(9000), params(PARAMS), CHARGE, null)).toMatchObject({ level: 'out' })
})

it('says why it can not be said', () => {
  expect(homewardOf({ ...copter(9), home: null }, params(PARAMS), CHARGE, null)).toEqual({ unknown: 'place' })
  expect(homewardOf(copter(9), params({}), CHARGE, null)).toEqual({ unknown: 'params' })
  expect(homewardOf(copter(9), params({ BATT_CAPACITY: 0 }), CHARGE, null)).toEqual({ unknown: 'capacity' })
  expect(homewardOf(copter(9, {}), params(PARAMS), CHARGE, null)).toEqual({ unknown: 'current' })
  expect(homewardOf(copter(9), params(PARAMS), { current: 0, reserve: 20 }, null)).toEqual({ unknown: 'current' })
})

it('believes the lower of what the battery says', () => {
  expect(chargeLeft({ ...copter(0), battery: { voltage: 12, current: 1, remaining: 50, at: 0 } }, 5000)).toBe(2500)
  expect(chargeLeft(copter(0, { consumed: 6000 }), 5000)).toBe(0)
})

it('does not go back and forth between now and soon', () => {
  expect([levelOf(1, 100, null), levelOf(0, 100, 'soon'), levelOf(20, 100, 'now'), levelOf(40, 100, 'now')])
    .toEqual(['soon', 'now', 'now', 'soon'])
})

it('reaches as far as it can get home from', () => {
  const round = reachOf(CALM, HOME, HOME, 200)
  expect(round).toHaveLength(72)
  round.forEach(at => expect(distanceBetween(HOME, at)).toBeCloseTo(1000, -1))
  const windy = reachOf({ ...CALM, wind: { from: 0, speed: 5 } }, HOME, HOME, 200)
  windy.forEach(at => expect(distanceBetween(HOME, at)).toBeLessThan(1000))
  expect(reachOf(CALM, offsetPlace(HOME, 3000, 0), HOME, 200)).toEqual([])
})

it('takes the current together', () => {
  expect(averaged([], 10)).toEqual([10, 10])
  expect(averaged([10, 10], 25)).toEqual([11, 10.125])
})

it('knows how a plane and a rover go home', () => {
  const plane = homewardOf(
    copter(1500, { consumed: 1000 }, 1), params({ BATT_CAPACITY: 5000, AIRSPEED_CRUISE: 15 }), CHARGE, null,
  )
  expect((plane as { seconds: number }).seconds).toBeCloseTo(600 - 100 - 13 - 30, -1)
  const rover = homewardOf(
    copter(200, { consumed: 1000 }, 10), params({ BATT_CAPACITY: 5000, WP_SPEED: 2 }), CHARGE, null,
  )
  expect((rover as { seconds: number }).seconds).toBeCloseTo(500, -1)
})
