// Missions of a pattern, and polygons made of others: a spline that climbs round a place, pictures taken all round one, letters
// written in the sky, and a polygon made larger. Pure geometry on a flat earth.
import { type Position, offsetPlace } from './geometry'
import { bearingBetween } from './route'
import { circlePlaces, missionItem, waypointsAt } from './survey'
import type { BareItem } from './wire'

/** MAV_CMD_NAV_SPLINE_WAYPOINT, MAV_CMD_DO_SET_ROI and MAV_CMD_DO_DIGICAM_CONTROL. */
const SPLINE = 82
const LOOK_AT = 201
const PICTURE = 203

/** Waypoints of a climbing spline to a round. */
const QUARTERS = 4

/** How long the vehicle stays where it takes a picture (s). */
const STAY_S = 2

/** Circles above each other. */
export interface Tower {
  /** The radius (m). */
  radius: number
  /** The lowest height above home (m). */
  from: number
  /** The highest (m). */
  to: number
  /** How much higher the next is (m). */
  step: number
  /** The bearing of the first place (degrees). */
  start: number
}

/**
 * The item that has the vehicle look at a place.
 *
 * @param centre the place
 * @returns the item
 */
function look(centre: Position): BareItem {
  return missionItem(LOOK_AT, { lat: centre.lat, lon: centre.lon, alt: 0, frame: 3 })
}

/**
 * A spline that goes round a place, then climbs round it.
 *
 * @param centre the place
 * @param tower how
 * @returns the items
 */
export function splineCircle(centre: Position, tower: Tower): BareItem[] {
  const { from, to, step } = tower
  const climbing = Math.ceil(Math.max(0, to - from) / step * QUARTERS)
  const places = Array.from({ length: QUARTERS + climbing + 1 }, (_, i) => offsetPlace(
    centre, tower.radius, tower.start + i * 360 / QUARTERS,
  ))
  const heights = places.map((_, i) => Math.min(Math.max(from, to), from + Math.max(0, i - QUARTERS) * step / QUARTERS))

  return [look(centre), ...waypointsAt(places, from).map((one, i) => ({ ...one, command: SPLINE, p4: 0, alt: heights[i]! }))]
}

/**
 * Pictures taken from all round a place, at several heights.
 *
 * @param centre the place
 * @param tower how
 * @param pictures how many to a round
 * @returns the items
 */
export function circleSurvey(centre: Position, tower: Tower, pictures: number): BareItem[] {
  const rounds = Math.floor(Math.max(0, tower.to - tower.from) / tower.step) + 1
  const { radius, start } = tower
  const places = circlePlaces(centre, { radius, points: pictures, start, clockwise: true }).slice(0, -1)

  return [look(centre), ...Array.from({ length: rounds }, (_, i) => (
    waypointsAt(places, tower.from + i * tower.step)
      .flatMap(one => [{ ...one, p1: STAY_S }, missionItem(PICTURE, { lat: 1 })])
  )).flat()]
}

/** A wall that is flown along. */
export interface Facade {
  /** How far from it (m). */
  distance: number
  /** On which side of the line, as it is drawn, the vehicle flies. */
  side: 'left' | 'right'
  /** The lowest height above home (m). */
  from: number
  /** The highest (m). */
  to: number
  /** How much higher the next pass is (m). */
  step: number
  /** How often the camera takes a picture (m; 0: not at all). */
  trigger: number
  /** Whether the mission begins with a takeoff and ends with a return. */
  takeoff?: boolean
}

/** MAV_CMD_CONDITION_YAW, MAV_CMD_DO_SET_CAM_TRIGG_DIST, MAV_CMD_NAV_TAKEOFF and MAV_CMD_NAV_RETURN_TO_LAUNCH. */
const TURN = 115
const TRIGGER = 206
const TAKEOFF = 22
const RETURN = 20

/**
 * The places beside a wall, and which way it is from them.
 *
 * @param line the wall, seen from above
 * @param facade how it is flown along
 * @returns the places
 */
function besideWall(line: readonly Position[], facade: Facade): { at: Position, heading: number }[] {
  const out = facade.side === 'left' ? -90 : 90

  return line.slice(1).flatMap((to, i) => {
    const from = line[i]!
    const bearing = bearingBetween(from, to)

    return [from, to].map(end => ({
      at: offsetPlace(end, facade.distance, bearing + out), heading: Math.round(bearing - out + 720) % 360,
    }))
  })
}

/**
 * Pictures of a wall: flown along it to and fro, higher each time, looking at it.
 *
 * @param line the wall, seen from above
 * @param facade how it is flown along
 * @returns the items
 */
export function facadeItems(line: readonly Position[], facade: Facade): BareItem[] {
  const { from, to, step, trigger } = facade
  const places = besideWall(line, facade)
  const passes = Array.from({ length: Math.floor(Math.max(0, to - from) / step) + 1 }, (_, i) => (
    (i % 2 === 0 ? places : places.toReversed()).flatMap(({ at, heading }) => [
      ...waypointsAt([at], from + i * step), missionItem(TURN, { p1: heading }),
    ])
  )).flat()
  const take = (p1: number): BareItem[] => (trigger > 0 ? [missionItem(TRIGGER, { p1, p3: Number(p1 > 0) })] : [])
  const [first, last] = facade.takeoff ? [[missionItem(TAKEOFF, { alt: from })], [missionItem(RETURN, {})]] : [[], []]

  return [...first, ...passes.slice(0, 2), ...take(trigger), ...passes.slice(2), ...take(0), ...last]
}

/** The letters as they are flown: places four wide and six high, across then up. */
const LETTERS: Readonly<Record<string, string>> = {
  'A': '00 26 40 33 13', 'B': '00 06 36 45 44 33 03 33 42 41 30 00', 'C': '45 36 16 05 01 10 30 41',
  'D': '00 06 26 44 42 20 00', 'E': '46 06 03 33 03 00 40', 'F': '46 06 03 33 03 00',
  'G': '45 36 16 05 01 10 30 41 43 23', 'H': '06 00 03 43 46 40', 'I': '26 20',
  'J': '46 41 30 10 01', 'K': '06 00 03 46 03 40', 'L': '06 00 40',
  'M': '00 06 23 46 40', 'N': '00 06 40 46', 'O': '10 01 05 16 36 45 41 30 10',
  'P': '00 06 36 45 44 33 03', 'Q': '10 01 05 16 36 45 41 30 10 30 22 40', 'R': '00 06 36 45 44 33 03 23 40',
  'S': '45 36 16 05 04 13 33 42 41 30 10 01', 'T': '06 46 26 20', 'U': '06 01 10 30 41 46',
  'V': '06 20 46', 'W': '06 10 23 30 46', 'X': '06 40 23 46 00',
  'Y': '06 23 46 23 20', 'Z': '06 46 00 40', '0': '10 01 05 16 36 45 41 30 10',
  '1': '05 26 20', '2': '05 16 36 45 44 00 40', '3': '06 46 23 33 42 41 30 10 01',
  '4': '30 36 02 42', '5': '46 06 04 34 43 41 30 00', '6': '45 36 16 05 01 10 30 41 42 33 03',
  '7': '06 46 10', '8': '13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33', '9': '01 10 30 41 45 36 16 05 04 13 43',
  '-': '03 43', '.': '20',
}

/** How high a letter is, and how far apart two begin. */
const LETTER_HEIGHT = 6
const LETTER_STEP = 6

/**
 * The places a text is written through: one line, letter after letter.
 *
 * @param text the text (letters, digits, `-` and `.`; others leave a gap)
 * @param at where the first letter's lower left corner is
 * @param size how high the letters are (m)
 * @param angle which way it is written (degrees from east, clockwise)
 * @returns the places
 */
export function textPlaces(text: string, at: Position, size: number, angle: number): Position[] {
  const scale = size / LETTER_HEIGHT

  return [...text.toUpperCase()].flatMap((letter, i) => (LETTERS[letter] ?? '').split(' ').filter(Boolean).map(point => {
    const [right, up] = [(i * LETTER_STEP + Number(point[0])) * scale, Number(point[1]) * scale]

    return offsetPlace(offsetPlace(at, right, 90 + angle), up, angle)
  }))
}

/** A direction or a place on the flat earth (m). */
interface Flat {
  x: number
  y: number
}

/** The least two edges' directions agree as a corner is made sharper: a spike would go to the horizon. */
const SHARPEST = 0.2

/**
 * The direction from a place to another.
 *
 * @param a the one
 * @param b the other
 * @returns the direction, one long
 */
function along(a: Flat, b: Flat): Flat {
  const length = Math.hypot(b.x - a.x, b.y - a.y)

  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
}

/**
 * Twice the area of a polygon.
 *
 * @param corners its corners
 * @returns the area; below 0 for one that goes clockwise
 */
function turned(corners: readonly Flat[]): number {
  return corners.reduce((sum, a, i) => {
    const b = corners[(i + 1) % corners.length]!

    return sum + a.x * b.y - b.x * a.y
  }, 0)
}

/**
 * The corners of a polygon moved out.
 *
 * @param corners the corners
 * @param by how far; below 0 is in for one that goes anticlockwise
 * @returns the corners; null when there is nothing left
 */
function moved(corners: readonly Flat[], by: number): Flat[] | null {
  const next = (list: readonly Flat[], i: number): Flat => list[(i + 1) % list.length]!
  const ways = corners.map((corner, i) => along(corner, next(corners, i)))
  const out = corners.map(({ x, y }, i) => {
    const [a, b] = [ways.at(i - 1)!, ways[i]!]
    const far = by / Math.max(SHARPEST, 1 + a.x * b.x + a.y * b.y)

    return { x: x + (a.y + b.y) * far, y: y - (a.x + b.x) * far }
  })
  const kept = ways.every((way, i) => way.x * (next(out, i).x - out[i]!.x) + way.y * (next(out, i).y - out[i]!.y) > 0)

  return kept ? out : null
}

/**
 * A polygon made larger, or smaller.
 *
 * @param polygon its corners
 * @param metres how far its edges are moved out (below 0: in)
 * @returns the corners; null when that leaves nothing of it
 */
export function grownPolygon(polygon: readonly Position[], metres: number): Position[] | null {
  const own = polygon.filter(({ lat, lon }, i) => lat !== polygon.at(i - 1)!.lat || lon !== polygon.at(i - 1)!.lon)
  if (own.length < 3) {
    return null
  }
  const origin = own[0]!
  const unit = offsetPlace(origin, 1, 45)
  const [x, y] = [(unit.lon - origin.lon) / Math.SQRT1_2, (unit.lat - origin.lat) / Math.SQRT1_2]
  const corners = own.map(({ lat, lon }) => ({ x: (lon - origin.lon) / x, y: (lat - origin.lat) / y }))
  const out = moved(corners, turned(corners) > 0 ? metres : -metres)

  return out && out.map(corner => ({ lat: origin.lat + corner.y * y, lon: origin.lon + corner.x * x }))
}
