// Vectors between a vehicle's axes and the Earth's.
import { expect, it } from 'vitest'
import { compassYaw, toBody, toEarth } from './rotate'

it('turns vectors, there and back', () => {
  const back = toEarth(toBody([1, 2, 3], [10, 20, 30]), [10, 20, 30])
  back.forEach((value, i) => expect(value).toBeCloseTo(i + 1))
  expect(toBody([0, 0, 1], [90, 0, 0])[1]).toBeCloseTo(1)
})

it('tells the heading of a tilted compass', () => {
  expect(compassYaw(toBody([200, 0, 400], [15, -10, 250]), 15, -10)).toBeCloseTo(250)
})
