// The round gauges.
import { expect, it } from 'vitest'
import { GAUGES, marks, needle, stretched } from './gauges'

const [climb, speed, , heading] = GAUGES as [typeof GAUGES[0], typeof GAUGES[0], typeof GAUGES[0], typeof GAUGES[0]]

it('points the needle along the scale, and no further', () => {
  expect([-10, 0, 10, 99].map(value => needle(climb, value))).toEqual([-135, 0, 135, 135])
  expect([0, 90, 270].map(value => needle(heading, value))).toEqual([0, 90, 270])
})

it('makes the scale longer for a value past its end', () => {
  expect(stretched(speed, 70)).toMatchObject({ max: 120, step: 20 })
  expect(stretched(speed, 20)).toBe(speed)
})

it('marks the scale, the compass once round', () => {
  expect(marks(climb).map(mark => mark.value)).toEqual([-10, -5, 0, 5, 10])
  expect(marks(heading).map(mark => mark.value)).toEqual([0, 45, 90, 135, 180, 225, 270, 315])
})
