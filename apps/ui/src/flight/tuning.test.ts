// The values of the Tuning view over time.
import { expect, it } from 'vitest'
import { unknownVehicle } from '../backend/vehicle'
import type { QuickField } from './fields'
import { type Series, withMoment } from './tuning'

it('keeps the values of the last while', () => {
  const field = { read: () => 7 } as unknown as QuickField
  const none = { read: () => undefined } as unknown as QuickField
  let series: Series = [[]];
  [1, 2, 3, 4].forEach(time => {
    series = withMoment(series, [field, none], { state: unknownVehicle(), time, keep: 2 })
  })
  expect(series).toEqual([[2, 3, 4], [7, 7, 7], [null, null, null]])
})
