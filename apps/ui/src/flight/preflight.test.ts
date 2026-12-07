// The checks before a flight.
import type { VehicleState } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { heard } from '../commands/testing'
import { unknownVehicle } from '../backend/vehicle'
import { checksOf } from './preflight'

const standings = (state: VehicleState, now = 0) => Object.fromEntries(checksOf(state, now).map(c => [c.id, c.standing]))

it('knows nothing of a vehicle never heard from', () => {
  expect(new Set(Object.values(standings(unknownVehicle())))).toEqual(new Set(['unknown']))
})

it('says what is good and what is not', () => {
  const gps = { fix: 3, satellites: 5, hdop: 0.9, geoid: null, at: 0 }
  const state = {
    ...heard(false), gps, battery: { voltage: 12, current: null, remaining: 80, at: 0 },
    values: { ekfVelocity: 0.1, ekfCompass: 0.9 },
  }
  expect(standings(state, 1000)).toEqual({
    link: 'good', gpsFix: 'good', satellites: 'bad', hdop: 'good', ekf: 'bad', battery: 'good', home: 'unknown',
  })
  expect(standings(state, 60_000).link).toBe('bad')
})
