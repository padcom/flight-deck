// Surveys: a polygon flown over in parallel lines, with a camera that takes pictures every so many metres; and a circle of
// waypoints. Pure geometry on a flat earth, which all a survey of some kilometres needs.
import { definitionOf } from './catalog'
import { type Position, distanceBetween, offsetPlace } from './geometry'
import { FRAME_ABOVE_HOME, FRAME_OWN } from './model'
import type { BareItem } from './wire'

/** How a polygon is flown over. */
export interface SurveyPlan {
  /** The height above home (m). */
  altitude: number
  /** Which way the lines go (degrees from north). */
  angle: number
  /** How far apart they are (m). */
  spacing: number
  /** How far past the polygon's edge they go on (m). */
  overshoot: number
  /** How often the camera takes a picture (m; 0: not at all). */
  trigger: number
  /** Whether the mission begins with a takeoff and ends with a return. */
  takeoff: boolean
}

/** A camera, and how its pictures overlap. */
export interface SurveyCamera {
  /** The sensor's width across the flight (mm). */
  sensorWidth: number
  /** Its height along the flight (mm). */
  sensorHeight: number
  /** The focal length (mm). */
  focal: number
  /** How much of a picture the next one along the line shows too (%). */
  overlap: number
  /** How much of a picture the line beside shows too (%). */
  sidelap: number
}

/** The most lines a survey has. */
const MAX_LINES = 1000

/** How much of a spacing more than a whole number of them is none: the places are rounded. */
const ROUNDING = 0.01

/** MAV_CMD_DO_SET_CAM_TRIGG_DIST. */
const TRIGGER = 206

/** MAV_CMD_NAV_WAYPOINT. */
const WAYPOINT = 16

/** MAV_CMD_NAV_TAKEOFF. */
const TAKEOFF = 22

/** MAV_CMD_NAV_RETURN_TO_LAUNCH. */
const RTL = 20

/** A point in metres: along the lines, and across them. */
interface Flat {
  along: number
  across: number
}

/**
 * The lines' spacing and the pictures' distance for a camera at a height.
 *
 * @param camera the camera
 * @param altitude the height (m)
 * @returns them (m)
 */
export function cameraSpacing(camera: SurveyCamera, altitude: number): Pick<SurveyPlan, 'spacing' | 'trigger'> {
  const ground = (sensor: number, shared: number): number => sensor * altitude / camera.focal * (1 - shared / 100)

  return { spacing: ground(camera.sensorWidth, camera.sidelap), trigger: ground(camera.sensorHeight, camera.overlap) }
}

/**
 * Where a place is from an origin, along and across lines of an angle.
 *
 * @param origin the origin
 * @param angle the lines' angle (degrees)
 * @param at the place
 * @returns the point
 */
function flatten(origin: Position, angle: number, at: Position): Flat {
  const north = distanceBetween(origin, { lat: at.lat, lon: origin.lon }) * Math.sign(at.lat - origin.lat)
  const east = distanceBetween(origin, { lat: origin.lat, lon: at.lon }) * Math.sign(at.lon - origin.lon)
  const turn = angle * Math.PI / 180

  return { along: north * Math.cos(turn) + east * Math.sin(turn), across: east * Math.cos(turn) - north * Math.sin(turn) }
}

/**
 * The place of a point.
 *
 * @param origin the origin
 * @param angle the lines' angle (degrees)
 * @param point the point
 * @returns the place
 */
function unflatten(origin: Position, angle: number, point: Flat): Position {
  return offsetPlace(offsetPlace(origin, point.along, angle), point.across, angle + 90)
}

/**
 * Where a line crosses the edges of a polygon, in order along it.
 *
 * @param corners the polygon
 * @param across where the line is
 * @returns how far along it the crossings are: in, out, in, out…
 */
function crossings(corners: readonly Flat[], across: number): number[] {
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length]!
    const crosses = (a.across <= across) !== (b.across <= across)

    return crosses ? [a.along + (across - a.across) / (b.across - a.across) * (b.along - a.along)] : []
  }).sort((one, other) => one - other)
}

/**
 * The stretches of a line that are within a polygon, as far as they go past its edges.
 *
 * @param corners the polygon
 * @param across where the line is
 * @param overshoot how far past the edges
 * @returns the stretches' ends
 */
function stretches(corners: readonly Flat[], across: number, overshoot: number): [Flat, Flat][] {
  const at = crossings(corners, across)

  return Array.from({ length: Math.floor(at.length / 2) }, (_, i) => [
    { along: at[2 * i]! - overshoot, across }, { along: at[2 * i + 1]! + overshoot, across },
  ])
}

/**
 * Where the lines of a survey are: evenly over a width, the first half a spacing from its edge.
 *
 * @param corners the polygon
 * @param spacing how far apart they are
 * @returns where they are
 */
function linesOver(corners: readonly Flat[], spacing: number): number[] {
  const all = corners.map(corner => corner.across)
  const [low, high] = [Math.min(...all), Math.max(...all)]
  const count = Math.min(MAX_LINES, Math.max(1, Math.ceil((high - low) / spacing - ROUNDING)))

  return Array.from({ length: count }, (_, i) => (low + high) / 2 + (i - (count - 1) / 2) * spacing)
}

/**
 * The places a survey of a polygon is flown through: along the lines, each back the other way.
 *
 * @param polygon the polygon's corners
 * @param plan how
 * @returns the places (none for fewer than three corners, or a spacing that is none)
 */
export function surveyRoute(polygon: readonly Position[], plan: Pick<SurveyPlan, 'angle' | 'spacing' | 'overshoot'>): Position[] {
  const { angle, spacing, overshoot } = plan
  if (polygon.length < 3 || !(spacing > 0)) {
    return []
  }
  const origin = polygon[0]!
  const corners = polygon.map(corner => flatten(origin, angle, corner))
  const lines = linesOver(corners, spacing).map(across => stretches(corners, across, overshoot))

  return lines.filter(line => line.length > 0).flatMap((line, i) => {
    const points = line.flat()

    return i % 2 === 0 ? points : points.toReversed()
  }).map(point => unflatten(origin, angle, point))
}

/**
 * An item.
 *
 * @param command its command
 * @param fields what it has
 * @returns the item
 */
function item(command: number, fields: Partial<BareItem>): BareItem {
  const frame = definitionOf(command).nav ? FRAME_ABOVE_HOME : FRAME_OWN

  return { command, frame, lat: null, lon: null, alt: null, p1: 0, p2: 0, p3: 0, p4: 0, autocontinue: true, ...fields }
}

/**
 * Waypoints through places.
 *
 * @param places the places
 * @param alt the height above home (m)
 * @returns the waypoints
 */
export function waypointsAt(places: readonly Position[], alt: number): BareItem[] {
  return places.map(({ lat, lon }) => item(WAYPOINT, {
    lat: Math.round(lat * 1e7) / 1e7, lon: Math.round(lon * 1e7) / 1e7, alt, p4: null,
  }))
}

/**
 * The items of a survey.
 *
 * @param polygon the polygon's corners
 * @param plan how it is flown
 * @returns the items (none when there is no route)
 */
export function surveyItems(polygon: readonly Position[], plan: SurveyPlan): BareItem[] {
  const route = waypointsAt(surveyRoute(polygon, plan), plan.altitude)
  if (route.length === 0) {
    return []
  }
  const trigger = (p1: number): BareItem[] => (plan.trigger > 0 ? [item(TRIGGER, { p1, p3: Number(p1 > 0) })] : [])
  const [first, last] = plan.takeoff ? [[item(TAKEOFF, { alt: plan.altitude })], [item(RTL, {})]] : [[], []]

  return [...first, route[0]!, ...trigger(plan.trigger), ...route.slice(1), ...trigger(0), ...last]
}

/**
 * The places of a circle, the first at a bearing from its centre, the last where it began.
 *
 * @param centre the centre
 * @param circle the radius (m), how many places, the first one's bearing (degrees), and whether it is flown clockwise
 * @param circle.radius the radius (m)
 * @param circle.points how many places
 * @param circle.start the first one's bearing
 * @param circle.clockwise whether it is flown clockwise
 * @returns the places
 */
export function circlePlaces(
  centre: Position, circle: { radius: number, points: number, start: number, clockwise: boolean },
): Position[] {
  const step = (circle.clockwise ? 360 : -360) / circle.points

  return Array.from({ length: circle.points + 1 }, (_, i) => offsetPlace(centre, circle.radius, circle.start + i * step))
}

/**
 * The area of a polygon.
 *
 * @param polygon its corners
 * @returns square metres
 */
export function areaOf(polygon: readonly Position[]): number {
  const corners = polygon.map(corner => flatten(polygon[0]!, 0, corner))
  const twice = corners.reduce((sum, a, i) => {
    const b = corners[(i + 1) % corners.length]!

    return sum + a.across * b.along - b.across * a.along
  }, 0)

  return Math.abs(twice) / 2
}

/** What a survey comes to. */
export interface SurveyFigures {
  /** The polygon's area (m²). */
  area: number
  /** How far is flown over it (m). */
  distance: number
  /** How many lines. */
  lines: number
  /** How many pictures are taken (the turns' too). */
  pictures: number
}

/**
 * What a survey comes to.
 *
 * @param polygon the polygon's corners
 * @param route the places it is flown through (surveyRoute)
 * @param trigger how often the camera takes a picture (m; 0: not at all)
 * @returns the figures
 */
export function surveyFigures(polygon: readonly Position[], route: readonly Position[], trigger: number): SurveyFigures {
  const distance = route.slice(1).reduce((sum, at, i) => sum + distanceBetween(route[i]!, at), 0)
  const pictures = trigger > 0 && route.length > 0 ? Math.floor(distance / trigger) + 1 : 0

  return { area: areaOf(polygon), distance, lines: route.length / 2, pictures }
}
