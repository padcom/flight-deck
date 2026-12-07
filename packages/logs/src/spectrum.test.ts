// The spectrum of a graph.
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { evaluate, parseExpression, readDataFlash } from './index'
import { spectrogramOf, spectrumOf } from './spectrum'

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

it('finds a vibration in batches of samples, with pauses between them', async () => {
  const e = new DfEncoder()
  e.define(1, 'ISBH', 'QHBBHHQf', 'TimeUS,N,type,instance,mul,smp_cnt,SampleUS,smp_rate')
  e.define(2, 'ISBD', 'QHHaaa', 'TimeUS,N,seqno,x,y,z')

  for (let n = 0; n < 4; n += 1) {
    const began = 1e6 + n * 3e6
    e.add(1, [began, n, 0, 1, 100, 1024, began, 2000], [])

    for (let part = 0; part < 32; part += 1) {
      const x = Array.from({ length: 32 }, (_, i) => Math.round(400 * Math.sin(2 * Math.PI * 250 * (part * 32 + i) / 2000)))
      e.add(2, [began + part, n, part], [], [[], [], [], x, x, x])
    }
  }
  const log = await readDataFlash(e.bytes(), () => Promise.resolve())
  const graph = evaluate(log, parseExpression('ISBACC[1].x'))
  expect(graph.time).toHaveLength(4096)
  expect(graph.time[1024]).toBeCloseTo(3, 6)
  const { hz, values } = spectrumOf(graph)!
  const peak = values.indexOf(Math.max(...values))
  expect(hz[peak]).toBeCloseTo(250, 6)
  expect(values[peak]).toBeCloseTo(4, 1)
})

it('finds when a frequency changes', () => {
  const time = Float64Array.from({ length: 8192 }, (_, i) => i / 400)
  const values = time.map(t => Math.sin(2 * Math.PI * (t < 10 ? 50 : 100) * t))
  const { columns, rows, values: all, most, from, to } = spectrogramOf({ time, values }, 256)!
  expect([rows, Math.round(most), from]).toEqual([128, 200, 0])
  expect(to).toBeCloseTo(20.48, 1)

  const peak = (column: number): number => {
    const of = all.slice(column * rows, (column + 1) * rows)

    return Math.round(of.indexOf(Math.max(...of)) / rows * most)
  }
  expect([peak(2), peak(columns - 3)]).toEqual([50, 100])
  expect(spectrogramOf({ time: new Float64Array(5), values: new Float64Array(5) })).toBeNull()
})
