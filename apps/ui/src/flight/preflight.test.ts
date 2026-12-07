// The checks before a flight.
import type { VehicleState } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { heard } from '../commands/testing'
import { unknownVehicle } from '../backend/vehicle'
import { checksOf, ownCheck } from './preflight'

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

it('checks a value and a parameter as the user says', () => {
  const s = { ...unknownVehicle(), values: { windSpeed: 4 } }
  const param = (name: string) => (name === 'FENCE_ENABLE' ? 1 : undefined)
  expect(ownCheck({ field: 'windSpeed', side: 'under', limit: 8 }, s, param)).toMatchObject({ standing: 'good', text: '4' })
  expect(ownCheck({ field: 'param:FENCE_ENABLE', side: 'equal', limit: 0 }, s, param).standing).toBe('bad')
  expect(ownCheck({ field: 'param:NOT_THERE', side: 'equal', limit: 0 }, s, param).standing).toBe('unknown')
})
