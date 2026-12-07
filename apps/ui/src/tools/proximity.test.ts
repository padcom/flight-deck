// What the vehicle's sensors see around it, drawn.
import { expect, it } from 'vitest'
import { arcsOf, rangeOf } from './proximity'

it('draws what is seen, the nose up', () => {
  const seen = { width: 90, distance: 5, scan: false }
  const readings = [{ ...seen, way: 90 }, { ...seen, way: 0, distance: 1 }, { ...seen, way: 'down' as const, distance: 90 }]
  expect(rangeOf(readings)).toBe(5)
  expect(rangeOf([{ ...seen, way: 0, distance: 900 }])).toBe(200)
  expect(arcsOf(readings, 10)).toEqual([
    { path: 'M35.36 -35.36A50 50 0 0 1 35.36 35.36', x: 42, y: -0, distance: 5, scan: false, near: 'mid' },
    expect.objectContaining({ x: 0, y: -10, near: 'near' }),
  ])
})
