// The survey of a wall (Mission Planner's FaceMap): flown along it to and fro, higher each time, looking at it. The wall may
// slope, and go up in benches, as a quarry's does.
import type { Position } from './geometry'
import { bearingBetween } from './route'
import {
  type SurveyPlan, missionItem, pictureItem, pictureStops, placesBeside, speedItems, stopsAt, triggered, waypointsAt,
} from './survey'
import type { BareItem } from './wire'

/** What a wall's survey has of any survey. */
type Flown = Pick<
  SurveyPlan,
  'shutter' | 'servo' | 'pwm' | 'pwm2' | 'cycle' | 'delay' | 'speed' | 'speedAfter' | 'split' | 'land' | 'home'
>

/** A wall that is flown along. */
export interface Wall extends Flown {
  /** How far from it (m). */
  distance: number
  /** On which side of the line, as it is drawn, the vehicle flies. */
  side: 'left' | 'right'
  /** How high its foot is above home (m). */
  base: number
  /** How high it is, or each of its benches (m). */
  height: number
  /** How high above the foot the first line is (m). */
  first: number
  /** How far apart the lines are, up the wall (m). */
  step: number
  /** How often the camera takes a picture (m; 0: not at all). */
  trigger: number
  /** How steep it is (degrees; nothing: 90, upright). */
  slope?: number
  /** How far down the camera looks (degrees; below 0 or nothing: square to the wall). */
  tilt?: number
  /** How many benches it has (nothing: 1). */
  benches?: number
  /** How wide the ground is between a bench and the next (m; nothing: 0). */
  berm?: number
  /** How many more lines are flown at the foot, looking further down (nothing: 0). */
  toeRuns?: number
  /** How much further down, each (degrees; nothing: 0). */
  toeTilt?: number
  /** Whether more pictures are taken at the corners. */
  corners?: boolean
  /** Whether it goes back along the wall when it would end at the far end. */
  back?: boolean
  /** Whether the mission begins with a takeoff and ends with a return. */
  takeoff?: boolean
}

/** A line along a wall. */
export interface WallLine {
  /** The places, as they are flown through. */
  places: Position[]
  /** Which way the vehicle looks from each of them on (degrees): one for each leg. */
  looks: number[]
  /** The height above home (m). */
  alt: number
  /** How far down the camera looks (degrees). */
  tilt: number
  /** The bench, from 0. */
  bench: number
}

/** MAV_CMD_CONDITION_YAW, DO_MOUNT_CONTROL, NAV_DELAY, NAV_TAKEOFF, NAV_LAND and NAV_RETURN_TO_LAUNCH. */
const [TURN, MOUNT, DELAY, TAKEOFF, LAND, RETURN] = [115, 205, 93, 22, 21, 20]

/** How far over the first line the vehicle comes, and the least height it goes home at (m). */
const CLEAR = 10

/** How long is waited for a picture at a corner (s). */
const STEADY = 3

/** The most lines up a bench. */
const MAX_LINES = 1000

/** How much of a spacing more than a whole number of them is none. */
const ROUNDING = 0.01

/**
 * The wall, with all that it may leave out.
 *
 * @param wall the wall
 * @returns it
 */
function whole(wall: Wall): Required<Pick<Wall, 'slope' | 'tilt' | 'benches' | 'berm' | 'toeRuns' | 'toeTilt'>> & Wall {
  const all = { slope: 90, benches: 1, berm: 0, toeRuns: 0, toeTilt: 0, ...wall }
  const tilt = all.tilt ?? -1

  return { ...all, tilt: tilt < 0 ? 90 - all.slope : tilt }
}

/**
 * How high above the foot of a bench its lines are: evenly, from the first to its top, as far apart as is asked or nearer.
 *
 * @param wall the wall
 * @returns metres
 */
function upsOf(wall: ReturnType<typeof whole>): number[] {
  const rise = wall.step * Math.sin(wall.slope * Math.PI / 180)
  const high = Math.max(0, wall.height - wall.first)
  const gaps = Math.min(MAX_LINES, Math.ceil(high / rise - ROUNDING))

  return Array.from({ length: Math.max(0, gaps) + 1 }, (_, i) => wall.first + (i === 0 ? 0 : high * i / gaps))
}

/**
 * The lines along a wall.
 *
 * @param line the wall's foot, seen from above
 * @param asked how it is flown along
 * @returns the lines (none for too few points, or lines that are no way apart)
 */
export function wallLines(line: readonly Position[], asked: Wall): WallLine[] {
  if (line.length < 2 || !(asked.step > 0)) {
    return []
  }
  const wall = whole(asked)
  const [down, steep] = [wall.tilt * Math.PI / 180, Math.tan(wall.slope * Math.PI / 180)]
  const out = wall.side === 'left' ? -1 : 1
  const ways = line.slice(1).map((to, i) => bearingBetween(line[i]!, to) - out * 90)
  const looks = ways.map(way => (Math.round(way) + 720) % 360)
  const toes = Array.from({ length: wall.toeRuns }, (_, i) => (
    { up: wall.first, bench: 0, tilt: Math.min(90, wall.tilt + (wall.toeRuns - i) * wall.toeTilt) }
  ))
  const all = Array.from({ length: wall.benches }, (_, bench) => upsOf(wall).map(up => ({ up, bench, tilt: wall.tilt }))).flat()

  return [...toes, ...all].map(({ up, bench, tilt }, i) => {
    const far = wall.distance * Math.cos(down) - up / steep - bench * (wall.berm + wall.height / steep)
    const places = placesBeside(line, out * far)
    const alt = Math.round((wall.base + bench * wall.height + up + wall.distance * Math.sin(down)) * 100) / 100

    return i % 2 === 0
      ? { places, looks, alt, tilt, bench }
      : { places: places.toReversed(), looks: looks.toReversed(), alt, tilt, bench }
  })
}

/**
 * The survey that a wall's lines are items of.
 *
 * @param wall the wall
 * @param altitude the line's height (m)
 * @returns the survey
 */
function planOf(wall: Wall, altitude: number): SurveyPlan {
  return { ...wall, altitude, angle: 0, spacing: wall.step, overshoot: 0, takeoff: wall.takeoff === true }
}

/**
 * The item that turns the vehicle.
 *
 * @param p1 which way (degrees)
 * @returns the item
 */
function look(p1: number): BareItem {
  return missionItem(TURN, { p1 })
}

/**
 * The items of a corner of a line, after its waypoint: pictures as it comes, and as it goes on.
 *
 * @param line the line
 * @param i the corner
 * @param wall the wall
 * @returns the items
 */
function cornerItems(line: WallLine, i: number, wall: Wall): BareItem[] {
  if (!wall.corners) {
    return []
  }
  const picture = [missionItem(203, { lat: 1 }), missionItem(DELAY, { p1: Math.max(STEADY, Number(wall.delay ?? 0)) })]
  // (a wait unlocks the vehicle's heading, so each is followed by the next turn)
  const [before, after] = [line.looks[i - 1], line.looks[i]]

  return [before, after].flatMap(way => (way === undefined ? [] : [look(way), ...picture]))
}

/**
 * The items of a line.
 *
 * @param line the line
 * @param wall the wall
 * @returns the items
 */
function lineItems(line: WallLine, wall: Wall): BareItem[] {
  const plan = planOf(wall, line.alt)
  const takes = pictureItem(plan)

  return line.places.flatMap((from, i) => {
    const to = line.places[i + 1]
    const stops = takes && to ? pictureStops([from, to], wall.trigger).slice(0, -1) : [from]
    const way = look(line.looks[i] ?? line.looks.at(-1)!)

    return stopsAt(stops, plan).flatMap((one, n) => (
      [one, ...n === 0 ? cornerItems(line, i, wall) : [], way, ...takes ?? []]
    ))
  })
}

/**
 * The items that a line begins with: the climb to the next bench, straight up before it goes in over it, and the camera's tilt.
 *
 * @param line the line
 * @param before the one before it
 * @returns the items
 */
function leadItems(line: WallLine, before: WallLine | undefined): BareItem[] {
  const tilt = missionItem(MOUNT, { p1: 0 - line.tilt })
  if (before === undefined) {
    return [tilt]
  }
  const climb = before.bench === line.bench ? [] : [...waypointsAt(before.places.slice(-1), line.alt), look(line.looks[0]!)]

  return [...climb, ...before.tilt === line.tilt ? [] : [tilt]]
}

/**
 * The items of lines with their pictures.
 *
 * @param lines the lines
 * @param wall the wall
 * @returns the items
 */
function flownItems(lines: readonly WallLine[], wall: Wall): BareItem[] {
  const plan = planOf(wall, 0)
  if ((wall.shutter ?? 'distance') === 'distance') {
    const [first, ...rest] = lines.map(line => lineItems(line, wall))

    return [
      ...leadItems(lines[0]!, undefined),
      ...triggered([...first!, ...rest.flatMap((items, i) => [...leadItems(lines[i + 1]!, lines[i]), ...items])], plan),
    ]
  }

  return lines.flatMap((line, i) => [...leadItems(line, lines[i - 1]), ...triggered(lineItems(line, wall), plan)])
}

/**
 * The items a flight ends with: home at a height that is clear of all it flew.
 *
 * @param lines the flight's lines
 * @param last where it ends
 * @param wall the wall
 * @returns the items
 */
function homeItems(lines: readonly WallLine[], last: Position, wall: Wall): BareItem[] {
  const { home } = wall
  if (!wall.land || !home) {
    return [missionItem(RETURN, {})]
  }
  const high = Math.max(CLEAR, ...lines.map(({ alt }) => alt))

  return [...waypointsAt([last, home], high), missionItem(LAND, { lat: home.lat, lon: home.lon, alt: 0 })]
}

/**
 * The items of a flight.
 *
 * @param lines its lines
 * @param wall the wall
 * @returns the items
 */
function flightItems(lines: readonly WallLine[], wall: Wall): BareItem[] {
  const [first, last] = [lines[0]!, lines.at(-1)!]
  const high = CLEAR + Math.max(0, first.alt)
  const returns = [wall.back, lines.length % 2 === 1].every(Boolean) ? last.places.toReversed() : []
  const after = speedItems(Number(wall.speed) > 0 ? wall.speedAfter : 0)
  const flown = [
    ...speedItems(wall.speed),
    ...flownItems(lines, wall),
    ...waypointsAt(returns, last.alt),
    missionItem(MOUNT, {}),
    ...after,
  ]
  const begin = [missionItem(TAKEOFF, { alt: high }), ...waypointsAt(first.places.slice(0, 1), high)]

  return wall.takeoff ? [...begin, ...flown, ...homeItems(lines, [...last.places, ...returns].at(-1)!, wall)] : flown
}

/**
 * The items of a wall's survey.
 *
 * @param line the wall's foot, seen from above
 * @param wall how it is flown along
 * @returns the items (none when there is no route)
 */
export function wallItems(line: readonly Position[], wall: Wall): BareItem[] {
  const lines = wallLines(line, wall)
  const parts = wall.takeoff ? Math.max(1, Math.min(lines.length, Math.round(Number(wall.split ?? 1)))) : 1
  const size = Math.ceil(lines.length / parts)

  return Array.from({ length: parts }, (_, i) => lines.slice(i * size, (i + 1) * size))
    .filter(part => part.length > 0).flatMap(part => flightItems(part, wall))
}
