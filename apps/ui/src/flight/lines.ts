// The lines of Flight Data's map that show where the vehicle goes, as Mission Planner draws them: its heading, its course, the
// bearing it steers and the one to its waypoint, the turn it is in, and the place it was sent to. Pure.
import type { VehicleState } from '@flight-deck/contract'
import type { LatLon } from '@flight-deck/ui-map'

/** The directions there are lines of. */
export type DirectionName = 'heading' | 'course' | 'nav' | 'target'

/** Slower than this (m/s) there is no course and no turn. */
const SLOW = 1

/** How much of a turn is shown (m), in how many pieces. */
const [LEAD, PIECES] = [100, 12]

const [GRAVITY, RAD, DEGREE] = [9.80665, Math.PI / 180, 111_320]

/** A direction to draw: degrees clockwise from north. */
export interface Direction {
  /** Its name. */
  name: DirectionName
  /** The direction (°). */
  degrees: number
}

/**
 * The course over the ground.
 *
 * @param s the vehicle's state
 * @returns degrees, or undefined when it is slow or not known
 */
export function courseOf(s: VehicleState): number | undefined {
  const { vn = 0, ve = 0 } = { ...s.position }

  return Math.hypot(vn, ve) < SLOW ? undefined : ((Math.atan2(ve, vn) / RAD) + 360) % 360
}

/**
 * The directions of a vehicle.
 *
 * @param s its state
 * @returns those known
 */
export function directionsOf(s: VehicleState): Direction[] {
  const { heartbeat, values, position, attitude } = { ...s, heartbeat: { armed: false, ...s.heartbeat } }
  const { navBearing, wpBearing } = heartbeat.armed ? values : {}
  const { heading } = { heading: attitude?.yaw, ...position }
  const all: [DirectionName, number | null | undefined][] = [
    ['nav', navBearing], ['target', wpBearing], ['course', courseOf(s)], ['heading', heading],
  ]

  return all.flatMap(([name, degrees]) => (typeof degrees === 'number' ? [{ name, degrees }] : []))
}

/**
 * A piece of a circle that begins at a place.
 *
 * @param from the place
 * @param course the course there (°)
 * @param radius the radius (m; to the left when negative)
 * @returns its points
 */
function arc(from: LatLon, course: number, radius: number): LatLon[] {
  const whole = Math.min(LEAD / Math.abs(radius), Math.PI) * Math.sign(radius)
  const start = course * RAD

  return Array.from({ length: PIECES + 1 }, (_, i) => {
    const turned = start + (whole * i) / PIECES
    const north = radius * (Math.sin(turned) - Math.sin(start))
    const east = radius * (Math.cos(start) - Math.cos(turned))

    return { lat: from.lat + north / DEGREE, lon: from.lon + east / (DEGREE * Math.cos(from.lat * RAD)) }
  })
}

/**
 * The radius of the turn a plane's bank and speed make.
 *
 * @param s its state
 * @returns metres, to the left when negative, or 0 when it isn't turning
 */
function radiusOf(s: VehicleState): number {
  const { groundspeed, roll } = { groundspeed: 0, roll: 0, ...s.hud, ...s.attitude }

  return Math.abs(roll) < 1 ? 0 : groundspeed ** 2 / (GRAVITY * Math.tan(roll * RAD))
}

/**
 * The turn a plane is in: a piece of the circle its bank and speed make.
 *
 * @param s the vehicle's state
 * @param plane whether it is a plane (the others don't bank to turn)
 * @returns the way ahead, none when it isn't turning
 */
export function turnOf(s: VehicleState, plane: boolean): LatLon[] {
  const course = courseOf(s)
  const radius = plane ? radiusOf(s) : 0

  return course === undefined || Math.abs(radius) < SLOW ? [] : arc(s.position!, course, radius)
}

/**
 * Where a vehicle in GUIDED was sent.
 *
 * @param s its state
 * @returns the place, or null
 */
export function destinationOf(s: VehicleState): LatLon | null {
  const { armed, modeName } = { armed: false, modeName: '', ...s.heartbeat }
  const { targetLat: lat, targetLon: lon } = s.values

  return armed && modeName === 'GUIDED' && lat ? { lat, lon: lon! } : null
}

/**
 * The corners of what a picture shows of flat ground.
 *
 * @param shot where it was taken, how high (m) and which way the camera's top was (°)
 * @param shot.lat latitude (°)
 * @param shot.lon longitude (°)
 * @param shot.alt height (m)
 * @param shot.yaw the direction (°)
 * @param field how much the camera sees, across and along (°)
 * @returns the corners
 */
export function footprint(shot: LatLon & { alt: number, yaw: number }, field: readonly [number, number]): LatLon[] {
  const [x, y] = field.map(angle => shot.alt * Math.tan(angle / 2 * RAD)) as [number, number]
  const [cos, sin] = [Math.cos(shot.yaw * RAD), Math.sin(shot.yaw * RAD)]

  return [[-x, y], [x, y], [x, -y], [-x, -y]].map(([right, ahead]) => ({
    lat: shot.lat + (ahead! * cos - right! * sin) / DEGREE,
    lon: shot.lon + (ahead! * sin + right! * cos) / (DEGREE * Math.cos(shot.lat * RAD)),
  }))
}

/** What the map's legend can explain: the lines, the turn, the place sent to, and the circles. */
export type LegendName = DirectionName | 'turn' | 'destination' | 'reach' | 'range'

/** What is drawn beside a vehicle's state. */
export interface Drawn {
  /** Whether it is a plane (only a plane's turn is drawn). */
  plane: boolean
  /** Whether how far it can still fly is drawn. */
  reach: boolean
  /** Whether the circle of the radio's range is drawn. */
  range: boolean
}

/**
 * What the map shows of a vehicle, as its legend lists it.
 *
 * @param s its state
 * @param drawn what else is drawn
 * @returns the names, in the legend's order
 */
export function legendOf(s: VehicleState, drawn: Drawn): LegendName[] {
  const shown = new Set<LegendName>(s.position === null ? [] : directionsOf(s).map(({ name }) => name))
  const more: [LegendName, boolean][] = [
    ['turn', s.position !== null && turnOf(s, drawn.plane).length > 0],
    ['destination', destinationOf(s) !== null],
    ['reach', drawn.reach],
    ['range', drawn.range],
  ]
  const order: LegendName[] = ['heading', 'course', 'nav', 'target']

  return [...order.filter(name => shown.has(name)), ...more.flatMap(([name, on]) => (on ? [name] : []))]
}
