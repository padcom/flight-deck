// Whether the vehicle can still get home: how long the way back takes (the distance, the wind, the speed it returns at, the climb
// and the landing), how long the battery lasts, and the places it can still fly to and get home from. An estimate. Pure.
import { type Position, bearingBetween, distanceBetween, offsetPlace } from '@flight-deck/mission'
import { modeFamilyOf } from '@flight-deck/contract'
import type { VehicleState } from '@flight-deck/contract'
import type { ParamStore } from '../backend/params'
import { paceOf } from '../plan/pace'

/** A vehicle's parameters. */
type Values = ParamStore['values']['value']

/** The wind. */
export interface Wind {
  /** Where it blows from (degrees). */
  from: number
  /** How fast (m/s). */
  speed: number
}

/** How a vehicle goes home. */
export interface Return {
  /** Through the air (m/s). */
  speed: number
  /** Whether the wind can push it faster than that. */
  pushed: boolean
  /** The wind. */
  wind: Wind
  /** What the climb and the landing take (s). */
  upDown: number
}

/** Why it can't be said. */
export type Unknown = 'params' | 'capacity' | 'current' | 'place'

/** How it is: fine, soon to be turned back, to be turned back now, or too far away already. */
export type Level = 'fine' | 'soon' | 'now' | 'out'

/** Whether it can still get home. */
export type Homeward = { unknown: Unknown } | {
  /** How it is. */
  level: Level
  /** How long it can stay where it is before it must turn back (s). */
  seconds: number
  /** How far it can fly and still get home (none when it can't). */
  reach: Position[]
}

/** The battery. */
export interface Charge {
  /** The current it gives (A). */
  current: number
  /** The part of it that is to be left (%). */
  reserve: number
}

/** The level that is below this is `soon` (s). */
const SOON = 180

/** A level that was `now` stays it until there is as much time as this (s). */
const AGAIN = 30

/** The slowest that counts as getting somewhere (m/s). */
const SLOWEST = 0.5

/** The height of a copter's slow landing (m). */
const SLOW_LANDING = 10

/** The fastest a fixed wing is taken to come down (m/s). */
const PLANE_DOWN = 2

/** What turning round, speeding up and slowing down take (s). */
const TURNING = { copter: 10, plane: 30 }

/** How many directions the reach is worked out in. */
const DIRECTIONS = 72

/** How often the reach in a direction is halved: to a thousandth. */
const HALVINGS = 12

/** No wind. */
const CALM: Wind = { from: 0, speed: 0 }

/** MAV_STATE_ACTIVE and MAV_STATE_CRITICAL: what ArduPilot says as it flies. */
const FLYING = [4, 5]

/**
 * Whether the vehicle flies (or drives), and is one that returns home.
 *
 * @param state the vehicle
 * @returns true when it does
 */
export function isAway(state: VehicleState): boolean {
  const { heartbeat } = state

  return heartbeat !== null && heartbeat.armed && FLYING.includes(heartbeat.systemStatus)
    && ['copter', 'plane', 'rover'].includes(modeFamilyOf(heartbeat.type))
}

/**
 * Whether the vehicle returns or lands already.
 *
 * @param state the vehicle
 * @returns true when it does
 */
export function isReturning(state: VehicleState): boolean {
  return /RTL|LAND/u.test(String(state.heartbeat?.modeName))
}

/**
 * The first of some parameters that is more than 0.
 *
 * @param values the vehicle's parameters
 * @param names the parameters, and how many of its units one of what is wanted is
 * @param otherwise what it is when there is none
 * @returns the value
 */
function firstOf(values: Values, names: Readonly<Record<string, number>>, otherwise: number): number {
  const found = Object.keys(names).find(name => Number(values.get(name)?.value) > 0)

  return found === undefined ? otherwise : values.get(found)!.value / names[found]!
}

/**
 * The wind the vehicle says.
 *
 * @param state the vehicle
 * @returns the wind (none when it doesn't say)
 */
function windOf(state: VehicleState): Wind {
  const { windDirection: from, windSpeed: speed } = state.values

  return typeof from === 'number' && typeof speed === 'number' ? { from, speed } : CALM
}

/**
 * How a copter goes home: as high as it returns, and down, slowly at the end.
 *
 * @param state the vehicle
 * @param values its parameters
 * @param alt how high it is (m)
 * @returns how
 */
function copterReturn(state: VehicleState, values: Values, alt: number): Return {
  const { speed, up, down } = paceOf(values, 5)
  const top = Math.max(alt, firstOf(values, { RTL_ALT_M: 1, RTL_ALT: 100 }, 0))
  const low = Math.min(top, SLOW_LANDING)
  const landing = low / firstOf(values, { LAND_SPD_MS: 1, LAND_SPEED: 100 }, 0.5)
  const waits = firstOf(values, { RTL_LOIT_TIME: 1000 }, 0)

  return {
    speed: firstOf(values, { RTL_SPEED_MS: 1, RTL_SPEED: 100 }, speed), pushed: false, wind: windOf(state),
    upDown: (top - alt) / up + (top - low) / down + landing + waits + TURNING.copter,
  }
}

/**
 * How a fixed wing goes home.
 *
 * @param state the vehicle
 * @param values its parameters
 * @param alt how high it is (m)
 * @returns how
 */
function planeReturn(state: VehicleState, values: Values, alt: number): Return {
  const { speed, up, down } = paceOf(values, 12)
  const top = Math.max(alt, firstOf(values, { RTL_ALTITUDE: 1, ALT_HOLD_RTL: 100 }, 0))

  return { speed, pushed: true, wind: windOf(state), upDown: (top - alt) / up + top / Math.min(down, PLANE_DOWN) + TURNING.plane }
}

/**
 * How the vehicle goes home.
 *
 * @param state the vehicle
 * @param values its parameters
 * @returns how
 */
export function returnOf(state: VehicleState, values: Values): Return {
  const alt = Math.max(0, state.position!.altRel)
  const ways = {
    plane: () => planeReturn(state, values, alt),
    rover: () => ({ speed: firstOf(values, { RTL_SPEED: 1 }, paceOf(values, 2).speed), pushed: false, wind: CALM, upDown: 0 }),
  }
  const family = modeFamilyOf(state.heartbeat!.type)

  return family === 'plane' || family === 'rover' ? ways[family]() : copterReturn(state, values, alt)
}

/**
 * How long a way takes.
 *
 * @param way how the vehicle goes
 * @param from where from
 * @param to where to
 * @returns the seconds (without end against a wind that is too strong)
 */
export function secondsOf(way: Return, from: Position, to: Position): number {
  const metres = distanceBetween(from, to)
  if (metres < 1) {
    return 0
  }
  const angle = (bearingBetween(from, to) - way.wind.from) * Math.PI / 180
  const across = way.wind.speed * Math.sin(angle)
  const over = Math.sqrt(Math.max(0, way.speed ** 2 - across ** 2)) - way.wind.speed * Math.cos(angle)
  const speed = way.pushed ? over : Math.min(over, way.speed)

  return speed < SLOWEST ? Number.POSITIVE_INFINITY : metres / speed
}

/**
 * How far the vehicle can fly and still get home in some time.
 *
 * @param way how it goes
 * @param here where it is
 * @param home where home is
 * @param seconds how long
 * @returns the outline (none when it can't get home)
 */
export function reachOf(way: Return, here: Position, home: Position, seconds: number): Position[] {
  const left = seconds - way.upDown
  const canBe = (at: Position): boolean => secondsOf(way, here, at) + secondsOf(way, at, home) <= left
  const most = Math.max(0, left) * (way.speed + way.wind.speed)
  const farthest = (bearing: number): Position => {
    let [near, far] = [0, most]
    Array.from({ length: HALVINGS }).forEach(() => {
      const middle = (near + far) / 2
      const fits = canBe(offsetPlace(here, middle, bearing))
      near = fits ? middle : near
      far = fits ? far : middle
    })

    return offsetPlace(here, near, bearing)
  }

  return canBe(here) ? Array.from({ length: DIRECTIONS }, (_, i) => farthest(i * 360 / DIRECTIONS)) : []
}

/**
 * The charge left.
 *
 * @param state the vehicle
 * @param capacity what its battery holds (mAh)
 * @returns mAh, or null when it isn't known
 */
export function chargeLeft(state: VehicleState, capacity: number): number | null {
  const { battery, values: { consumed } } = state
  const lefts = [[consumed, (mah: number) => capacity - mah], [battery?.remaining, (percent: number) => capacity * percent / 100]]
  const said = (lefts as [number | null | undefined, (value: number) => number][])
    .flatMap(([value, left]) => (typeof value === 'number' ? left(value) : []))

  return said.length === 0 ? null : Math.max(0, Math.min(...said))
}

/**
 * How it is.
 *
 * @param seconds how long it can stay before it must turn back
 * @param reserve how long the battery's part that is to be left lasts (s)
 * @param before how it was
 * @returns the level
 */
export function levelOf(seconds: number, reserve: number, before: Level | null): Level {
  const late = ['now', 'out'].includes(String(before)) ? AGAIN : 0
  const levels = [
    [seconds + reserve <= 0, 'out'], [seconds <= late, 'now'], [seconds <= SOON, 'soon'], [true, 'fine'],
  ] as const

  return levels.find(([is]) => is)![1]
}

/**
 * What isn't known of the vehicle.
 *
 * @param state the vehicle
 * @param values its parameters
 * @param current the current (A)
 * @returns what, or undefined when all is
 */
function missingOf(state: VehicleState, values: Values, current: number): Unknown | undefined {
  const capacity = Number(values.get('BATT_CAPACITY')?.value)
  const lacks = [
    [[state.position, state.home].includes(null), 'place'],
    [values.size === 0, 'params'],
    [!(capacity > 0), 'capacity'],
    [[chargeLeft(state, capacity), current || null].includes(null), 'current'],
  ] as const

  return lacks.find(([is]) => is)?.[1]
}

/**
 * Whether the vehicle can still get home.
 *
 * @param state the vehicle, which flies
 * @param values its parameters
 * @param charge its battery
 * @param before how it was
 * @returns whether
 */
export function homewardOf(state: VehicleState, values: Values, charge: Charge, before: Level | null): Homeward {
  const unknown = missingOf(state, values, charge.current)
  if (unknown !== undefined) {
    return { unknown }
  }
  const { position, home } = state
  const capacity = values.get('BATT_CAPACITY')!.value
  const left = chargeLeft(state, capacity)
  const [way, lasts] = [returnOf(state, values), (mah: number) => mah * 3.6 / charge.current]
  const kept = capacity * charge.reserve / 100
  const until = lasts(left! - kept)
  const seconds = until - way.upDown - secondsOf(way, position!, home!)

  return { level: levelOf(seconds, lasts(kept), before), seconds, reach: reachOf(way, position!, home!, until) }
}

/**
 * How it was.
 *
 * @param was whether it could get home
 * @returns the level, or null
 */
export function levelIn(was: Homeward | null): Level | null {
  return was !== null && 'level' in was ? was.level : null
}
