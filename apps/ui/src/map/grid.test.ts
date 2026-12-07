// The lines of the coordinates over a map.
import { expect, it } from 'vitest'
import { linesBetween, stepFor } from './grid'

it('has at most eight lines, at round numbers', () => {
  expect([stepFor(360), stepFor(1), stepFor(0.0123), stepFor(1e-9)]).toEqual([30, 0.2, 0.002, 0.00005])
  expect(linesBetween(20.995, 21.0101, 0.005)).toEqual(['20.995', '21.000', '21.005', '21.010'])
  expect(linesBetween(-1, 1, 1)).toEqual(['-1', '0', '1'])
  expect(linesBetween(1.1, 1.2, 1)).toEqual([])
})
