// The patterns made on the map: landings, searches and what goes round a building.
import { expect, it } from 'vitest'
import { distanceBetween } from './geometry'
import { PATTERNS, PATTERN_KINDS, freshPattern, keptPattern } from './generators'
import { bearingBetween } from './route'
import { squarePlaces } from './search'
import { roundStructure } from './structure'
import { placeOf } from './geometry'
import { problemsOf } from './validate'
import type { PlanItem } from './model'
import type { BareItem } from './wire'

const AT = { lat: 52, lon: 21 }
const BOX = [{ lat: 52, lon: 21 }, { lat: 52.0004, lon: 21 }, { lat: 52.0004, lon: 21.0006 }, { lat: 52, lon: 21.0006 }]

/**
 * Items with ids.
 *
 * @param items the items
 * @returns them
 */
function named(items: readonly BareItem[]): PlanItem[] {
  return items.map((item, i) => ({ ...item, id: i + 1 }))
}

it('lands along a runway, after a circle that touches its line', () => {
  const values = { ...freshPattern('landing'), heading: 90, altitude: 40, slope: 6, radius: 75, returns: 1 }
  const items = named(PATTERNS.landing.items([AT], values)!)
  expect(items.map(({ command }) => command)).toEqual([189, 31, 21])
  const centre = placeOf(items[1]!)!
  // (it comes from the west, 381 m away; the circle is clockwise, so its centre is on the right: south)
  expect(bearingBetween(AT, centre)).toBeLessThan(270)
  expect(distanceBetween(AT, centre)).toBeCloseTo(Math.hypot(40 / Math.tan(6 * Math.PI / 180), 75), 0)
  expect(items[1]).toMatchObject({ alt: 40, p2: 75, p4: 1, frame: 3 })
  expect(items[2]).toMatchObject({ ...AT, alt: 0 })
  expect(PATTERNS.landing.items([AT], { ...values, clockwise: 0 })![1]).toMatchObject({ p2: -75 })
})

it('lands straight in, and upright', () => {
  const values = { ...freshPattern('vtolLanding'), circle: 0, heading: 0 }
  const items = PATTERNS.vtolLanding.items([AT], values)!
  expect(items.map(({ command }) => command)).toEqual([16, 16, 85])
  expect(distanceBetween(AT, { lat: items[1]!.lat!, lon: items[1]!.lon! })).toBeCloseTo(300, 0)
  expect(items[1]!.lat).toBeLessThan(AT.lat)
})

it('is dragged by the beginning of the approach', () => {
  const { grip, dragged } = PATTERNS.landing
  const values = freshPattern('landing')
  const to = PATTERNS.vtolLanding.grip!(AT, { heading: 45, distance: 500 })
  const after = dragged!(AT, values, to)
  expect(after.heading).toBeCloseTo(45, 0)
  expect(distanceBetween(grip!(AT, after), to)).toBeLessThan(10)
  expect(PATTERNS.vtolLanding.dragged!(AT, freshPattern('vtolLanding'), to).distance).toBeCloseTo(500, 0)
  expect(PATTERNS.sector.dragged!(AT, freshPattern('sector'), to)).toMatchObject({ heading: 225 })
  expect(PATTERNS.square.dragged!(AT, freshPattern('square'), to).heading).toBeCloseTo(225, 0)
  expect(PATTERNS.sector.grip!(AT, freshPattern('sector')).lat).toBeGreaterThan(52)
  expect(PATTERNS.square.grip!(AT, freshPattern('square')).lat).toBeGreaterThan(52)
})

it('searches in a square that grows', () => {
  const places = squarePlaces(AT, { spacing: 40, legs: 6, heading: 0, clockwise: true })
  const lengths = places.slice(1).map((to, i) => Math.round(distanceBetween(places[i]!, to)))
  expect(lengths).toEqual([40, 40, 80, 80, 120, 120])
  expect(Math.round(bearingBetween(places[1]!, places[2]!))).toBe(90)
  expect(Math.round(bearingBetween(...squarePlaces(AT, { spacing: 40, legs: 2, heading: 0, clockwise: false }).slice(1) as [
    typeof AT, typeof AT]))).toBe(270)
})

it('searches in sectors, every other leg through the middle', () => {
  const items = PATTERNS.sector.items([AT], { ...freshPattern('sector'), takeoff: 0, rounds: 2, radius: 200 })!
  const places = items.map(({ lat, lon }) => ({ lat: lat!, lon: lon! }))
  expect(places).toHaveLength(15)
  const lengths = places.slice(1).map((to, i) => Math.round(distanceBetween(places[i]!, to) / 10) * 10)
  expect(lengths.slice(0, 7)).toEqual([200, 200, 400, 200, 400, 200, 200])
})

it('goes round a building from the top down, looking at it', () => {
  const items = PATTERNS.structure.items(BOX, { ...freshPattern('structure'), from: 5, to: 15, step: 5, trigger: 4 })!
  expect([items[0]!.command, items[0]!.alt, items.at(-1)!.command]).toEqual([22, 15, 20])
  const heights = items.filter(({ command }) => command === 16).map(({ alt }) => alt)
  expect([heights[0], heights.at(-2), heights.at(-1)]).toEqual([15, 5, 15])
  // (the box is drawn clockwise from its south-west corner: the west wall first, seen looking east)
  expect(items.find(({ command }) => command === 115)!.p1).toBe(90)
  const other = PATTERNS.structure.items(BOX.toReversed(), freshPattern('structure'))!
  expect(other.find(({ command }) => command === 115)!.p1).toBe(270)
  expect(items.filter(({ command }) => command === 206)).toHaveLength(2)
})

it('does not go into a gap that is too narrow', () => {
  const notch = [[0, 0], [60, 0], [60, 60], [40, 60], [40, 20], [20, 20], [20, 60], [0, 60]]
    .map(([x, y]) => ({ lat: 52 + y! / 111_320, lon: 21 + x! / 68_536 }))
  expect(roundStructure(notch, 15)).toBeNull()
  expect(PATTERNS.structure.items(notch, freshPattern('structure'))).toBeNull()
  expect(roundStructure(notch, 5)).not.toBeNull()
  expect(roundStructure(BOX.slice(0, 2), 5)).toBeNull()
})

it('makes items that have nothing wrong, of every pattern', () => {
  PATTERN_KINDS.forEach(kind => {
    const items = named(PATTERNS[kind].items(BOX, freshPattern(kind))!)
    const problems = problemsOf({ name: '', items, defaults: { alt: 20, frame: 3, low: 0 } })
    expect(problems.filter(({ level }) => level === 'error')).toEqual([])
  })
  expect(keptPattern('square', { ...freshPattern('square'), legs: 1000, spacing: 0 })).toMatchObject({ legs: 200, spacing: 1 })
})
