// Spectrograms as pictures.
import { expect, it } from 'vitest'
import { heat, pixelsOf } from './heat'

it('draws the strongest red, the greatest frequency at the top', () => {
  const pixels = pixelsOf({ columns: 2, rows: 2, values: Float32Array.of(0, 0, 0, 1) }, true)
  expect([...pixels.slice(4, 7)]).toEqual(heat(1))
  expect([...pixels.slice(0, 3)]).toEqual(heat(0))
  expect([...pixelsOf({ columns: 1, rows: 2, values: Float32Array.of(1, 0.5) }, false).slice(0, 3)]).toEqual(heat(0.5))
})
