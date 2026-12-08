// The patterns that are made on the map: what each asks for, the point that can be dragged besides its place, and its items.
import { type Position, distanceBetween, offsetPlace } from './geometry'
import { approachDistance, approachPlace, landingItems } from './landing'
import { bearingBetween } from './route'
import { sectorPlaces, squarePlaces } from './search'
import { structureItems } from './structure'
import { missionItem, waypointsAt } from './survey'
import type { BareItem } from './wire'

/** The patterns. */
export const PATTERN_KINDS = ['landing', 'vtolLanding', 'square', 'sector', 'structure'] as const

/** One of them. */
export type PatternKind = typeof PATTERN_KINDS[number]

/** What a pattern is asked to be: numbers by name, and 0 or 1 for what is or isn't so. */
export type PatternValues = Readonly<Record<string, number>>

/** A number a pattern asks for. */
export interface PatternNumber {
  /** The least. */
  min: number
  /** The most. */
  max: number
  /** Its unit. */
  unit: string
  /** What it is at first. */
  fresh: number
}

/** A pattern. */
export interface PatternDef {
  /** The numbers it asks for. */
  numbers: Readonly<Record<string, PatternNumber>>
  /** What may or may not be so, and whether it is at first. */
  checks: Readonly<Record<string, number>>
  /** The items, or null when there are none that are safe. */
  items(points: readonly Position[], values: PatternValues): BareItem[] | null
  /** The point that can be dragged, when there is one. */
  grip?(at: Position, values: PatternValues): Position
  /** What changes when it is. */
  dragged?(at: Position, values: PatternValues, to: Position): PatternValues
}

const metres = (fresh: number, min = 1, max = 100_000): PatternNumber => ({ min, max, unit: 'm', fresh })
const HEADING: PatternNumber = { min: 0, max: 360, unit: '°', fresh: 0 }
const SLOPE: PatternNumber = { min: 1, max: 30, unit: '°', fresh: 6 }

/** MAV_CMD_NAV_TAKEOFF and MAV_CMD_NAV_RETURN_TO_LAUNCH. */
const TAKEOFF = 22
const RETURN = 20

/**
 * A number within what it may be, to one place.
 *
 * @param value the number
 * @param limits what it may be
 * @returns the number
 */
function kept(value: number, limits: PatternNumber): number {
  return Math.round(Math.min(limits.max, Math.max(limits.min, value)) * 10) / 10
}

/**
 * How far from the touchdown a landing's approach begins.
 *
 * @param values the landing
 * @returns metres
 */
function distanceOf(values: PatternValues): number {
  return values.slope === undefined ? values.distance! : approachDistance(values.altitude!, values.slope)
}

/**
 * A landing.
 *
 * @param vtol whether it is upright
 * @param numbers what it asks for, besides what every one does
 * @param dragged what changes when the beginning of the approach is so far away
 * @returns the pattern
 */
function landing(
  vtol: boolean, numbers: PatternDef['numbers'], dragged: (values: PatternValues, distance: number) => PatternValues,
): PatternDef {
  return {
    numbers: { heading: HEADING, altitude: metres(40, 5, 10_000), ...numbers, radius: metres(75, 5, 10_000) },
    checks: { circle: 1, clockwise: 1, returns: 0 },
    items: ([at], values) => landingItems(at!, {
      heading: values.heading!, altitude: values.altitude!, distance: distanceOf(values), vtol,
      radius: values.circle ? values.radius! : 0, clockwise: Boolean(values.clockwise), returns: Boolean(values.returns),
    }),
    grip: (at, values) => approachPlace(at, { heading: values.heading!, distance: distanceOf(values) }),
    dragged: (at, values, to) => ({
      ...values, heading: kept(bearingBetween(to, at), HEADING), ...dragged(values, Math.max(1, distanceBetween(at, to))),
    }),
  }
}

/**
 * Waypoints through the places of a search.
 *
 * @param places the places
 * @param values the search
 * @returns the items
 */
function searchItems(places: readonly Position[], values: PatternValues): BareItem[] {
  const alt = values.altitude!
  const [first, last] = values.takeoff ? [[missionItem(TAKEOFF, { alt, p1: 20 })], [missionItem(RETURN, {})]] : [[], []]

  return [...first, ...waypointsAt(places, alt), ...last]
}

const DISTANCE = metres(300, 10, 10_000)
const RADIUS = metres(300, 5, 100_000)
const SEARCH_CHECKS = { clockwise: 1, takeoff: 1 }

/** What every pattern is. */
export const PATTERNS: Readonly<Record<PatternKind, PatternDef>> = {
  landing: landing(false, { slope: SLOPE }, (values, distance) => (
    { slope: kept(Math.atan2(values.altitude!, distance) * 180 / Math.PI, SLOPE) }
  )),
  vtolLanding: landing(true, { distance: DISTANCE }, (_, distance) => ({ distance: kept(distance, DISTANCE) })),
  square: {
    numbers: {
      altitude: metres(50, 1, 10_000), spacing: metres(40, 1, 10_000), legs: { min: 2, max: 200, unit: '', fresh: 12 },
      heading: HEADING,
    },
    checks: SEARCH_CHECKS,
    items: ([at], values) => searchItems(squarePlaces(at!, {
      spacing: values.spacing!, legs: Math.round(values.legs!), heading: values.heading!, clockwise: Boolean(values.clockwise),
    }), values),
    grip: (at, values) => offsetPlace(at, values.spacing! * 3, values.heading!),
    dragged: (at, values, to) => ({ ...values, heading: kept(bearingBetween(at, to), HEADING) }),
  },
  sector: {
    numbers: {
      altitude: metres(50, 1, 10_000), radius: RADIUS, rounds: { min: 1, max: 4, unit: '', fresh: 1 }, heading: HEADING,
    },
    checks: SEARCH_CHECKS,
    items: ([at], values) => searchItems(sectorPlaces(at!, {
      radius: values.radius!, rounds: Math.round(values.rounds!), heading: values.heading!, clockwise: Boolean(values.clockwise),
    }), values),
    grip: (at, values) => offsetPlace(at, values.radius!, values.heading!),
    dragged: (at, values, to) => ({
      ...values, heading: kept(bearingBetween(at, to), HEADING), radius: kept(distanceBetween(at, to), RADIUS),
    }),
  },
  structure: {
    numbers: {
      distance: metres(15, 2, 1000), from: metres(5, 1, 10_000), to: metres(20, 1, 10_000), step: metres(5, 0.5, 1000),
      trigger: metres(0, 0, 10_000),
    },
    checks: { takeoff: 1 },
    items: (points, values) => structureItems(points, {
      distance: values.distance!, from: values.from!, to: values.to!, step: values.step!, trigger: values.trigger!,
      takeoff: Boolean(values.takeoff),
    }),
  },
}

/**
 * What a pattern is asked to be at first.
 *
 * @param kind the pattern
 * @returns the values
 */
export function freshPattern(kind: PatternKind): PatternValues {
  const { numbers, checks } = PATTERNS[kind]

  return { ...Object.fromEntries(Object.entries(numbers).map(([name, { fresh }]) => [name, fresh])), ...checks }
}

/**
 * Values with every number within what it may be.
 *
 * @param kind the pattern
 * @param values the values
 * @returns them
 */
export function keptPattern(kind: PatternKind, values: PatternValues): PatternValues {
  const { numbers } = PATTERNS[kind]
  const within = Object.entries(numbers).map(([name, { min, max }]) => [name, Math.min(max, Math.max(min, values[name]!))])

  return { ...values, ...Object.fromEntries(within) }
}
