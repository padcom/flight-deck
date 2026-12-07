// Where a spectrum is strongest.
import { expect, it } from 'vitest'
import { curveOf, peaksOf } from './peaks'

it('finds the strongest frequencies', () => {
  const [hz, values] = [Float64Array.of(0, 1, 2, 3, 4, 5), Float64Array.of(9, 1, 3, 1, 5, 2)]
  expect(peaksOf(hz, values, 3)).toEqual([4, 2])
})

it('draws a spectrum, of strengths or of decibels', () => {
  const [hz, values] = [Float64Array.of(0, 100), Float64Array.of(0.1, 1)]
  expect(curveOf(hz, values, false)).toBe('0.0,88.5 1000.0,3.0')
  expect(curveOf(hz, values, true)).toBe('0.0,26.8 1000.0,3.0')
})
