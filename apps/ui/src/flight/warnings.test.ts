// The user's own warnings.
import { expect, it } from 'vitest'
import { unknownVehicle } from '../backend/vehicle'
import { type Warning, warner } from './warnings'

it('says a warning of two conditions when both are so, and again as often as it says', () => {
  const said: string[] = []
  const take = warner(one => said.push(one.text))
  const warning: Warning = {
    field: 'windSpeed', side: 'over', limit: 8, text: 'windy', repeat: 5, and: { field: 'landedState', side: 'equal', limit: 2 },
  }
  const at = (windSpeed: number, landedState: number, seconds: number) => take(
    [warning], { ...unknownVehicle(), values: { windSpeed, landedState } }, seconds * 1000,
  )
  at(9, 1, 0)
  expect(said).toHaveLength(0)
  at(9, 2, 1)
  at(9, 2, 3)
  expect(said).toHaveLength(1)
  at(9, 2, 6)
  expect(said).toHaveLength(2)
  at(5, 2, 7)
  at(9, 2, 8)
  expect(said).toHaveLength(3)
})
