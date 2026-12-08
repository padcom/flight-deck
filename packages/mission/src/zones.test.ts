// Whether a mission stays where it may be.
import { expect, it } from 'vitest'
import type { Fence } from './areas'
import { offsetPlace } from './geometry'
import type { Plan, PlanItem } from './model'
import { missionItem } from './survey'
import { type Bounds, boundsProblems, isWithin } from './zones'

const HOME = { lat: 52, lon: 21 }
const FREE: Bounds = { fences: [], union: false, radius: null, top: null, zones: [], home: HOME, loiter: 50 }

/**
 * A place.
 *
 * @param east metres east of home
 * @param north metres north of it
 * @returns the place
 */
function at(east: number, north: number) {
  return offsetPlace(offsetPlace(HOME, east, 90), north, 0)
}

/**
 * The corners of a box.
 *
 * @param west its west side, metres east of home
 * @param south its south side, metres north of it
 * @param size how large it is
 * @returns the corners
 */
function box(west: number, south: number, size: number) {
  return [at(west, south), at(west + size, south), at(west + size, south + size), at(west, south + size)]
}

/**
 * A polygon fence.
 *
 * @param kind in or out
 * @param points the corners
 * @returns the fence
 */
function fence(kind: Fence['kind'], points: ReturnType<typeof box>): Fence {
  return { shape: 'polygon', kind, points }
}

/**
 * A mission of waypoints.
 *
 * @param places where they are
 * @param last what comes after them
 * @returns the mission
 */
function mission(places: [number, number][], ...last: Partial<PlanItem>[]): Plan {
  const items = [...places.map(([x, y]) => ({ command: 16, ...at(x, y), alt: 30 })), ...last]

  return {
    name: '', defaults: { alt: 20, frame: 3, low: 0 },
    items: items.map((item, i) => ({ ...missionItem(item.command!, { frame: 3, ...item }), id: i + 1 })),
  }
}

/**
 * What is wrong.
 *
 * @param plan the mission
 * @param bounds where it may be
 * @returns the items' numbers and the messages
 */
function wrong(plan: Plan, bounds: Partial<Bounds>): string[] {
  return boundsProblems(plan, { ...FREE, ...bounds }).map(({ key, params }) => `${String(params!.number)} ${key}`)
}

const round = fence('inclusion', box(-100, -100, 200))

it('is content without bounds, and within them', () => {
  expect(wrong(mission([[50, 50], [-500, 50]]), {})).toEqual([])
  expect(wrong(mission([[50, 50], [-50, 50]]), { fences: [round] })).toEqual([])
  expect(isWithin(box(0, 0, 10), at(5, 5))).toBe(true)
})

it('says which way leaves a fence, there and back', () => {
  expect(wrong(mission([[50, 50], [150, 50], [50, -50]]), { fences: [round] })).toEqual(['2 fenceOut', '3 fenceOut'])
})

it('sees a leg that crosses a place to stay out of, with both its ends outside it', () => {
  const pole: Fence = { shape: 'circle', kind: 'exclusion', centre: at(50, 0), radius: 2 }
  expect(wrong(mission([[0, 0], [100, 0]]), { fences: [pole] })).toEqual(['2 fenceIn'])
  expect(wrong(mission([[0, 0], [100, 0]]), { fences: [fence('exclusion', box(50, -1, 2))] })).toEqual(['2 fenceIn'])
  expect(wrong(mission([[0, 0], [0, 100]]), { fences: [pole] })).toEqual([])
  const bend = fence('inclusion', [
    at(-10, -10), at(110, -10), at(110, 10), at(60, 10), at(60, -5), at(40, -5), at(40, 10), at(-10, 10),
  ])
  expect(wrong(mission([[0, 0], [100, 0]]), { fences: [bend] })).toEqual(['2 fenceOut'])
})

it('has to be in every fence to stay in, or in any of them', () => {
  const other = fence('inclusion', box(90, -100, 200))
  const plan = mission([[0, 0], [200, 0]])
  expect(wrong(plan, { fences: [round, other] })).toEqual(['1 fenceOut', '2 fenceOut'])
  expect(wrong(plan, { fences: [round, other], union: true })).toEqual([])
  expect(wrong(mission([[0, 0], [400, 0]]), { fences: [round, other], union: true })).toEqual(['2 fenceOut'])
})

it('looks at the way home, the jumps and the circles', () => {
  const wall = fence('exclusion', box(40, -5, 10))
  expect(wrong(mission([[0, 90], [90, 90], [90, 0]], { command: 20 }), { fences: [wall] })).toEqual(['4 fenceIn'])
  const jump = mission([[0, 0], [0, 90], [90, 90], [90, 0]], { command: 177, p1: 1, p2: 1 })
  expect(wrong(jump, { fences: [wall] })).toEqual(['5 fenceIn'])
  expect(wrong(mission([], { command: 18, ...at(0, 90), alt: 30, p3: 0 }), { fences: [round] })).toEqual(['1 fenceOut'])
  expect(wrong(mission([[0, 90]], { command: 20 }), { home: null, fences: [round] })).toEqual([])
})

it('knows the vehicle\'s own limits', () => {
  expect(wrong(mission([[50, 0], [150, 0]]), { radius: 100 })).toEqual(['2 fenceFar'])
  expect(wrong(mission([[50, 0]], { command: 22, alt: 60 }), { top: 25 })).toEqual(['1 fenceHigh', '2 fenceHigh'])
  expect(wrong(mission([[50, 0]]), { top: 30, radius: 100, home: null })).toEqual([])
})

it('names the airspaces, and only those that begin low enough', () => {
  const zone = { name: 'R 12', points: box(40, -50, 100) }
  const plan = mission([[0, 0], [60, 0]])
  const [found] = boundsProblems(plan, { ...FREE, zones: [zone] })
  expect(found).toMatchObject({ key: 'airspace', params: { zone: 'R 12', number: 2 } })
  expect(wrong(plan, { zones: [{ ...zone, floor: 900, sea: false }, { ...zone, points: box(500, 500, 10) }] })).toEqual([])
  const high = { ...zone, floor: 900, sea: true }
  expect(wrong(plan, { zones: [high] })).toEqual(['2 airspace'])
  expect(wrong(plan, { zones: [high], home: { ...HOME, alt: 100 } })).toEqual([])
  expect(wrong(plan, { zones: [high], home: { ...HOME, alt: 880 } })).toEqual(['2 airspace'])
  const absolute = mission([[0, 0]], { command: 16, ...at(60, 0), alt: 950, frame: 0 })
  expect(wrong(absolute, { zones: [high], home: { ...HOME, alt: 0 } })).toEqual(['2 airspace'])
})
