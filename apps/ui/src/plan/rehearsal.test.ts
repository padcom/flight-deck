import type { RehearsalPoint } from '@flight-deck/contract'
import type { PlanItem } from '@flight-deck/mission'
import { expect, it } from 'vitest'
import { type RehearsalRun, findingsOf } from './rehearsal'

const HOME = { lat: 52, lon: 21 }

/**
 * A point of a flight.
 *
 * @param t when, and how far north
 * @param alt how high
 * @param more what else is so
 * @returns the point
 */
function point(t: number, alt: number, more: Partial<RehearsalPoint> = {}): RehearsalPoint {
  return { t, lat: 52 + t * 1e-5, lon: 21, alt, sea: alt + 100, wp: 2, mode: 'AUTO', ...more }
}

const items = [22, 16, 20].map((command, id) => (
  { id, command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat: 52.001, lon: 21, alt: 20, autocontinue: true } as PlanItem
))

/**
 * A rehearsal that is over.
 *
 * @param points where it was
 * @param more what else is so
 * @returns the rehearsal
 */
function rehearsed(points: RehearsalPoint[], more: Partial<RehearsalRun> = {}): RehearsalRun {
  return {
    stage: 'done', end: 'landed', time: 60, said: [], points: [...points, point(99, 0, { wp: 3 })],
    basis: {
      kind: 'copter', items, home: HOME, low: 10, estimate: { seconds: 60, endless: false }, own: true,
      bounds: { fences: [], union: false, radius: null, top: null, zones: [], home: HOME, loiter: 0 },
    },
    ...more,
  }
}

const flat = (count: number): { home: number, places: number[] } => ({ home: 100, places: Array<number>(count).fill(100) })
const keys = (run: RehearsalRun, ground = flat(run.points.length)): string[] => findingsOf(run, ground).map(({ key }) => key)

it('finds nothing wrong with a flight that is as it should be', () => {
  expect(keys(rehearsed([point(0, 0, { wp: 1, mode: 'GUIDED' }), point(1, 20), point(2, 20)]))).toEqual(['lowest'])
})

it('says how low it came, and that it would have hit the ground, but not for the landing', () => {
  expect(keys(rehearsed([point(1, 20), point(2, 5)]))).toEqual(['low'])
  const hit = rehearsed([point(1, 20), point(2, 20)])
  expect(findingsOf(hit, { home: 100, places: [100, 150, 100] })[0])
    .toMatchObject({ key: 'hit', level: 'error', params: { depth: 30 } })
  expect(keys(rehearsed([point(1, 5)]))).toEqual(['neverHigh'])
  expect(findingsOf(hit, { home: null, places: [] }).map(({ key }) => key)).toEqual(['noGround'])
})

it('says where it left a fence, and where it left the mission', () => {
  const far = rehearsed([point(1, 20), point(2, 20), point(50, 20, { mode: 'RTL' })])
  far.basis.bounds = { ...far.basis.bounds, radius: 30, top: 15 }
  const found = findingsOf(far, flat(4))
  expect(found.map(({ key }) => key)).toEqual(['mode', 'fenceHigh', 'fenceFar', 'lowest'])
  expect(found[2]!.at).toMatchObject({ lat: 52.0005 })
})

it('says what was not reached, what took long, what the vehicle said, and that the settings are not its own', () => {
  const run = rehearsed([point(1, 20)], { end: 'long', time: 900, said: ['Crash', 'Crash'] })
  run.points.pop()
  run.basis.own = false
  expect(keys(run)).toEqual(['notReached', 'long', 'slow', 'said', 'lowest', 'notOwn'])
  expect(keys(rehearsed([], { basis: { ...run.basis, kind: 'rover', own: true } }))).toEqual([])
})
