// How long a mission takes.
import { expect, it } from 'vitest'
import { durationOf } from './duration'
import { offsetPlace } from './geometry'
import type { PlanItem } from './model'
import { missionItem } from './survey'

const HOME = { lat: 52, lon: 21 }
const PACE = { speed: 10, up: 2, down: 1, loiter: 50, fixedWing: false }
const FAR = offsetPlace(HOME, 1000, 0)

/**
 * How long items take.
 *
 * @param items the items
 * @param pace how fast
 * @returns seconds, and whether it goes on
 */
function taken(items: Partial<PlanItem>[], pace: Partial<typeof PACE> = {}): [number, boolean] {
  const all = items.map((item, i) => ({ ...missionItem(item.command!, { frame: 3, ...item }), id: i + 1 }))
  const plan = { name: '', items: all, defaults: { alt: 20, frame: 3, low: 0 } }
  const { seconds, endless } = durationOf(plan, HOME, { ...PACE, ...pace })

  return [Math.round(seconds), endless]
}

const UP = { command: 22, alt: 20 }
const THERE = { command: 16, ...FAR, alt: 20 }

it('counts the climb, the way there and back, and the way down', () => {
  expect(taken([UP, THERE, { command: 20 }])).toEqual([10 + 100 + 100 + 20, false])
  expect(taken([UP, THERE, { command: 21, ...HOME }], { fixedWing: true })).toEqual([210, false])
  expect(taken([UP, { ...THERE, alt: 520 }])).toEqual([10 + 250, false])
  expect(taken([])).toEqual([0, false])
})

it('counts what is waited for, what is flown round, and other speeds', () => {
  expect(taken([{ ...THERE, p1: 7, alt: 0 }])).toEqual([107, false])
  expect(taken([{ ...THERE, p1: 7, alt: 0 }], { fixedWing: true })).toEqual([100, false])
  expect(taken([{ command: 19, p1: 30 }, { command: 93, p1: 5 }, { command: 93, p1: -1 }])).toEqual([35, false])
  expect(taken([{ command: 18, ...HOME, alt: 0, p1: 2 }])).toEqual([63, false])
  expect(taken([{ command: 178, p1: 1, p2: 20 }, { ...THERE, alt: 0 }])).toEqual([50, false])
  expect(taken([{ command: 178, p1: 1, p2: -1 }, { command: 82, ...FAR, alt: 0 }, { command: 206 }])).toEqual([100, false])
})

it('follows the jumps, and says when there is no end', () => {
  const [a, b] = [{ ...THERE, alt: 0 }, { command: 16, ...HOME, alt: 0 }]
  expect(taken([a, b, { command: 177, p1: 1, p2: 2 }])).toEqual([600, false])
  expect(taken([a, b, { command: 177, p1: 1, p2: -1 }])).toEqual([200, true])
  expect(taken([a, { command: 17, ...HOME, alt: 0 }, b])).toEqual([200, true])
  expect(taken([{ command: 177, p1: 1, p2: 1e9 }])).toEqual([0, true])
})
