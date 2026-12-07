// Where a spectrum is strongest.
import { expect, it } from 'vitest'
import { peaksOf } from './peaks'

it('finds the strongest frequencies', () => {
  const [hz, values] = [Float64Array.of(0, 1, 2, 3, 4, 5), Float64Array.of(9, 1, 3, 1, 5, 2)]
  expect(peaksOf(hz, values, 3)).toEqual([4, 2])
})
