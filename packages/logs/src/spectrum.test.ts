// The spectrum of a graph.
import { expect, it } from 'vitest'
import { spectrumOf } from './spectrum'

it('finds the frequency and the strength of a vibration', () => {
  const time = Float64Array.from({ length: 4096 }, (_, i) => i / 400)
  const values = time.map(t => 5 + 3 * Math.sin(2 * Math.PI * 50 * t))
  const { hz, values: strengths } = spectrumOf({ time, values })!
  const peak = strengths.indexOf(Math.max(...strengths))
  expect(hz[peak]).toBeCloseTo(50, 6)
  expect(strengths[peak]).toBeCloseTo(3, 1)
  expect(strengths[peak + 20]).toBeLessThan(0.01)
  expect(hz.at(-1)).toBeCloseTo(200, 0)
})

it('has none of too few values', () => {
  expect(spectrumOf({ time: new Float64Array(5), values: new Float64Array(5) })).toBeNull()
})
