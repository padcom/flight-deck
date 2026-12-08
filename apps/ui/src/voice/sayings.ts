// When which spoken message is due (Mission Planner's, and Flight Deck's own): found by looking at the vehicle again and again,
// and comparing it with the last look. Nothing here makes a sound.
import type { HeartbeatState, LinkState, VehicleState } from '@flight-deck/contract'
import { type Units, inHeight, inSpeed } from '../units'

/** A message that is due. */
export interface Saying {
  /** Its name in messages.json. */
  id: string
  /** Its value. */
  value?: string | number
}

/** What the settings say about it; 0 for never. */
export interface Limits {
  /** The battery is low below this (%). */
  battery: number
  /** The height is low at this (m). */
  altitude: number
  /** The ground speed is low below this (m/s). */
  groundspeed: number
  /** The airspeed is. */
  airspeed: number
  /** How often height and speed are said (s). */
  status: number
}

/** A look at the vehicle. */
export interface Look {
  /** When (ms). */
  now: number
  /** The vehicle's system id. */
  system: number | null
  /** The vehicle. */
  state: VehicleState
  /** The link. */
  link: LinkState
  /** The compass calibration's phase. */
  compass: string
  /** What must be done to get home ('' for nothing): the alarm's key. */
  homeward: string
  /** The limits. */
  limits: Limits
  /** The units. */
  units: Units
}

/** Finds what is due in two looks. */
type Finder = (look: Look, before: Look) => Saying[]

/** What is said of heights, by unit. */
const ALTITUDES = { m: 'altitudeMetres', ft: 'altitudeFeet' } as const

/** What is said of speeds, by unit. */
const SPEEDS = { 'm/s': 'speedMetres', 'km/h': 'speedKilometres', 'mph': 'speedMiles', 'kn': 'speedKnots' } as const

/** What is said of the alarms on the way home. */
const HOMEWARD: Readonly<Record<string, string>> = {
  'flight.alarm.turnBack': 'turnBack', 'flight.alarm.outOfReach': 'outOfReach',
}

/** A battery that isn't there has less (V). */
const NO_BATTERY = 5

/** MAV_LANDED_STATE of a vehicle on the ground. */
const ON_GROUND = 1

/**
 * A message, if something is so.
 *
 * @param so whether it is
 * @param id the message
 * @param value its value
 * @returns the message, or none
 */
const when = (so: boolean, id: string, value?: string | number): Saying[] => {
  const saying = value === undefined ? { id } : { id, value }

  return so ? [saying] : []
}

/**
 * Whether the motors are armed.
 *
 * @param look a look
 * @returns true when they are
 */
export const isArmed = (look: Look): boolean => look.state.heartbeat?.armed === true

/**
 * What changed in the heartbeat.
 *
 * @param now the heartbeat
 * @param was the one before
 * @returns what is due
 */
function beat(now: HeartbeatState, was: HeartbeatState): Saying[] {
  return [
    ...when(now.armed !== was.armed, now.armed ? 'armed' : 'disarmed'),
    ...when(now.type === was.type && now.mode !== was.mode, 'mode', now.modeName),
  ]
}

/**
 * The motors and the mode.
 *
 * @param look the look
 * @param before the one before
 * @returns what is due
 */
const beats: Finder = (look, before) => {
  const [now, was] = [look.state.heartbeat, before.state.heartbeat]

  return now === null || was === null ? [] : beat(now, was)
}

/**
 * Whether the vehicle flies a mission.
 *
 * @param look a look
 * @returns true when it does
 */
const isOnMission = (look: Look): boolean => isArmed(look) && look.state.heartbeat?.modeName === 'AUTO'

/**
 * The next waypoint, in a mission that is flown.
 *
 * @param look the look
 * @param before the one before
 * @returns what is due
 */
const waypoints: Finder = (look, before) => {
  const [now, was] = [look.state.values.wpNumber, before.state.values.wpNumber]
  const known = [now, was].every(one => typeof one === 'number')

  return known && now !== was ? when(isOnMission(look), now === 0 ? 'home' : 'waypoint', Number(now)) : []
}

/** What is said when the link becomes another: from, to. */
const LINKS: Readonly<Record<string, string>> = {
  'connecting connected': 'connected', 'disconnected connected': 'connected', 'failed connected': 'connected',
  'connected lost': 'connectionLost', 'connected failed': 'connectionLost', 'lost connected': 'connectionBack',
}

/**
 * The link.
 *
 * @param look the look
 * @param before the one before
 * @returns what is due
 */
const links: Finder = (look, before) => {
  const id = LINKS[`${before.link.kind} ${look.link.kind}`]

  return id === undefined ? [] : [{ id }]
}

/**
 * Calibrations and the way home.
 *
 * @param look the look
 * @param before the one before
 * @returns what is due
 */
const others: Finder = (look, before) => {
  const home = look.homeward === before.homeward ? undefined : HOMEWARD[look.homeward]

  return [
    ...when(look.compass === 'success' && before.compass !== 'success', 'compassDone'),
    ...home === undefined ? [] : [{ id: home }],
  ]
}

/**
 * The height, to be said.
 *
 * @param look a look
 * @returns the message, or none when it isn't known
 */
function heightOf(look: Look): Saying[] {
  const { state, units } = look

  return state.position === null ? [] : [{ id: ALTITUDES[units.height], value: inHeight(state.position.altRel, units) }]
}

/**
 * A height that became low.
 *
 * @param look the look
 * @param before the one before
 * @returns what is due
 */
const altitude: Finder = (look, before) => {
  const limit = look.limits.altitude
  const isLow = ({ state }: Look): boolean => state.position !== null && state.position.altRel <= limit
  const isHigh = ({ state }: Look): boolean => state.position !== null && state.position.altRel > limit
  const fell = isHigh(before) && isLow(look)

  return [limit > 0, fell, isArmed(look)].every(Boolean) ? [{ id: 'lowAltitude' }, ...heightOf(look)] : []
}

/**
 * The speed, to be said.
 *
 * @param look a look
 * @returns the message, or none when it isn't known
 */
function speedOf(look: Look): Saying[] {
  const { state, units } = look

  return state.hud === null ? [] : [{ id: SPEEDS[units.speed], value: inSpeed(state.hud.groundspeed, units) }]
}

/** What is said as long as it is so: what finds it, and how often (s). */
interface Repeated {
  /** How often. */
  seconds(look: Look): number
  /** Finds it. */
  find(look: Look): Saying[]
}

/**
 * Whether the vehicle flies, as far as is known.
 *
 * @param look a look
 * @returns true when it does
 */
const flies = (look: Look): boolean => isArmed(look) && look.state.values.landedState !== ON_GROUND

/**
 * A speed that is low.
 *
 * @param of which
 * @param id its message
 * @returns what says it
 */
const slow = (of: 'groundspeed' | 'airspeed', id: string): Repeated => ({
  seconds: () => 10,
  find: look => when(flies(look) && look.state.hud !== null && look.state.hud[of] < look.limits[of], id),
})

/** What is said as long as it is so. */
const REPEATED: readonly Repeated[] = [
  {
    seconds: () => 30,
    find: ({ state: { battery }, limits }) => {
      const { voltage, remaining } = battery ?? { voltage: 0, remaining: null }

      return remaining === null ? [] : when(voltage >= NO_BATTERY && remaining < limits.battery, 'battery', remaining)
    },
  },
  {
    seconds: () => 5,
    find: look => {
      const seconds = look.link.kind === 'lost' ? Math.floor((look.now - look.link.since) / 5000) * 5 : 0

      return when(isArmed(look) && seconds > 0, 'noData', seconds)
    },
  },
  slow('groundspeed', 'lowGroundspeed'),
  slow('airspeed', 'lowAirspeed'),
  {
    seconds: look => look.limits.status,
    find: look => (look.limits.status > 0 && look.link.kind === 'connected' ? [...heightOf(look), ...speedOf(look)] : []),
  },
]

/**
 * Looks for something said as long as it is so.
 *
 * @param one it
 * @returns finds it when it is due
 */
function repeater(one: Repeated): (look: Look) => Saying[] {
  const { seconds, find } = one
  let last = -Infinity

  return look => {
    const found = look.now - last < seconds(look) * 1000 ? [] : find(look)
    last = found.length > 0 ? look.now : last

    return found
  }
}

/**
 * Looks at the vehicle: a first look at one, or another's, says only what is said as long as it is so.
 *
 * @returns takes a look, and gives the messages that are due
 */
export function createLooker(): (look: Look) => Saying[] {
  let before: Look | null = null
  const repeated = REPEATED.map(repeater)

  return look => {
    const was = before ?? look
    before = look
    const changes = was.system === look.system ? [beats, waypoints, altitude, others] : []

    return [...[links, ...changes].flatMap(find => find(look, was)), ...repeated.flatMap(find => find(look))]
  }
}
