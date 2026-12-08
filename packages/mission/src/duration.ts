// How long a mission takes: an estimate, from the speeds the vehicle is set to. The wind, the turns and the speeding up are left
// out, and a spline is taken for a straight line.
import { type Position, distanceBetween, placeOf } from './geometry'
import { FRAME_ABOVE_HOME, type Plan, type PlanItem } from './model'

/** How fast a vehicle flies. */
export interface Pace {
  /** Along (m/s). */
  speed: number
  /** Up (m/s). */
  up: number
  /** Down (m/s). */
  down: number
  /** The radius of loiters that do not say (m). */
  loiter: number
  /** Whether it can't stop in the air. */
  fixedWing: boolean
}

/** How long. */
export interface Duration {
  /** Seconds. */
  seconds: number
  /** Whether it goes on until the pilot ends it: the seconds are those until then. */
  endless: boolean
}

/** The most items that are flown: a mission that jumps without an end has more. */
const MOST = 100_000

/** MAV_CMD_DO_JUMP. */
const JUMP = 177

/** A mission as it is flown. */
interface Flight {
  pace: Pace
  home: Position | null
  at: Position | null
  alt: number
  speed: number
  seconds: number
  endless: boolean
  /** How often each jump was taken. */
  jumps: Map<number, number>
}

/**
 * The time to another height.
 *
 * @param flight the flight
 * @param to the height (m)
 * @returns seconds
 */
function climb(flight: Flight, to: number): number {
  const by = to - flight.alt

  return by > 0 ? by / flight.pace.up : -by / flight.pace.down
}

/**
 * Flies to a place and a height, at once.
 *
 * @param flight the flight
 * @param to the place (null: here)
 * @param alt the height (null: this)
 */
function go(flight: Flight, to: Position | null, alt: number | null): void {
  const [from, end, height] = [flight.at, to ?? flight.at, alt ?? flight.alt]
  const along = [from, end].filter(one => one !== null)
  const far = along.length < 2 ? 0 : distanceBetween(along[0]!, along[1]!)
  flight.seconds += Math.max(far / flight.speed, climb(flight, height))
  flight.at = end
  flight.alt = height
}

/**
 * Comes down to the ground; a fixed wing comes down on its way.
 *
 * @param flight the flight
 */
function descend(flight: Flight): void {
  flight.seconds += flight.pace.fixedWing ? 0 : climb(flight, 0)
  flight.alt = 0
}

/**
 * Flies to an item.
 *
 * @param flight the flight
 * @param item the item
 */
function goTo(flight: Flight, item: PlanItem): void {
  go(flight, placeOf(item), item.frame === FRAME_ABOVE_HOME ? item.alt : null)
}

/**
 * Lands.
 *
 * @param flight the flight
 * @param item the landing
 */
function land(flight: Flight, item: PlanItem): void {
  go(flight, placeOf(item), null)
  descend(flight)
}

/**
 * Takes off.
 *
 * @param flight the flight
 * @param item the takeoff
 */
function takeOff(flight: Flight, item: PlanItem): void {
  go(flight, null, Number(item.alt))
}

/**
 * Stays.
 *
 * @param flight the flight
 * @param seconds how long
 */
function stay(flight: Flight, seconds: number | null): void {
  flight.seconds += Math.max(0, Number(seconds))
}

/** What each command does; the others take no time. */
const DOES: Readonly<Record<number, (flight: Flight, item: PlanItem) => void>> = {
  16: (flight, item) => {
    goTo(flight, item)
    stay(flight, flight.pace.fixedWing ? 0 : item.p1)
  },
  17: (flight, item) => {
    goTo(flight, item)
    flight.endless = true
  },
  18: (flight, item) => {
    goTo(flight, item)
    stay(flight, Number(item.p1) * 2 * Math.PI * (Math.abs(Number(item.p3)) || flight.pace.loiter) / flight.speed)
  },
  19: (flight, item) => {
    goTo(flight, item)
    stay(flight, item.p1)
  },
  20: flight => {
    go(flight, flight.home, null)
    descend(flight)
  },
  21: land,
  22: takeOff,
  31: goTo,
  36: goTo,
  82: goTo,
  84: takeOff,
  85: land,
  93: (flight, item) => stay(flight, item.p1),
  178: (flight, item) => {
    flight.speed = [0, 1].includes(Number(item.p1)) && Number(item.p2) > 0 ? Number(item.p2) : flight.speed
  },
}

/**
 * Where a jump goes on.
 *
 * @param flight the flight
 * @param items the mission
 * @param i the jump
 * @returns the item, from 0
 */
function jumped(flight: Flight, items: readonly PlanItem[], i: number): number {
  const { id, p1, p2 } = items[i]!
  const taken = flight.jumps.get(id) ?? 0
  const goes = Number(p1) > 0 && taken < Number(p2)
  flight.endless = Number(p2) < 0
  flight.jumps.set(id, taken + 1)

  return goes ? p1! - 1 : i + 1
}

/**
 * Flies an item.
 *
 * @param flight the flight
 * @param items the mission
 * @param i the item
 * @returns the next
 */
function fly(flight: Flight, items: readonly PlanItem[], i: number): number {
  const item = items[i]!
  if (item.command === JUMP) {
    return jumped(flight, items, i)
  }
  DOES[item.command]?.(flight, item)

  return i + 1
}

/**
 * How long a mission takes.
 *
 * @param plan the mission
 * @param home where it begins and returns to, when that is known
 * @param pace how fast the vehicle flies
 * @returns how long
 */
export function durationOf(plan: Plan, home: Position | null, pace: Pace): Duration {
  const flight: Flight = { pace, home, at: home, alt: 0, speed: pace.speed, seconds: 0, endless: false, jumps: new Map() }
  let [i, flown] = [0, 0]
  while ([i < plan.items.length, flown < MOST, !flight.endless].every(Boolean)) {
    i = fly(flight, plan.items, i)
    flown += 1
  }

  return { seconds: flight.seconds, endless: [flight.endless, flown >= MOST].includes(true) }
}
