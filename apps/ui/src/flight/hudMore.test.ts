// What the HUD draws besides its model.
import { expect, it } from 'vitest'
import { unknownVehicle } from '../backend/vehicle'
import { heard } from '../commands/testing'
import { METRIC } from '../units'
import { hudMoreOf, isSlow } from './hudMore'

it('marks what a vehicle that flies by itself makes for', () => {
  const position = { lat: 1, lon: 2, altMsl: 0, altRel: 30, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 }
  const values = { altError: 5, speedError: 0, navBearing: 90, xtrackError: 2 }
  const auto = heard(true, 3)
  const flying = { ...auto, heartbeat: { ...auto.heartbeat!, modeName: 'AUTO' }, position, values }
  expect(hudMoreOf(flying, METRIC, 0)).toMatchObject({ targets: { altitude: 35, heading: 90, speed: undefined }, crosstrack: 2 })
  expect(hudMoreOf({ ...flying, heartbeat: { ...flying.heartbeat, armed: false } }, METRIC, 0).targets).toEqual({})
  expect(hudMoreOf(unknownVehicle(), METRIC, 0)).toEqual({ targets: {}, turn: undefined, time: expect.any(String) })
})

it('says when a plane flies slower than it may', () => {
  const armed = heard(true)
  const plane = (modeName: string, airspeed: number) => ({
    ...armed, heartbeat: { ...armed.heartbeat!, type: 1, modeName },
    hud: { airspeed, groundspeed: 5, climb: 0, throttle: 0, heading: 0 },
  } as unknown as typeof armed)
  expect(isSlow(plane('CRUISE', 9), 10)).toBe(true)
  expect([isSlow(plane('CRUISE', 11), 10), isSlow(plane('QHOVER', 1), 10), isSlow(armed, 10)]).toEqual([false, false, false])
})
