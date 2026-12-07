// Surveys: a polygon flown over in parallel lines, with a camera that takes pictures every so many metres; and a circle of
// waypoints. Pure geometry on a flat earth, which all a survey of some kilometres needs.
import { definitionOf } from './catalog'
import { type Position, distanceBetween, offsetPlace } from './geometry'
import { bearingBetween } from './route'
import { FRAME_ABOVE_HOME, FRAME_OWN } from './model'
import type { BareItem } from './wire'

/** Where a survey begins: wherever it comes, near home, or at a corner. */
export const SURVEY_STARTS = ['any', 'home', 'northWest', 'northEast', 'southWest', 'southEast'] as const

/** What takes a survey's pictures: the distance flown, the same on the lines only, the camera's shutter, or a servo. */
export const SURVEY_SHUTTERS = ['distance', 'lines', 'camera', 'servo'] as const

/** The lines a polygon is flown over in. */
export interface SurveyShape {
  /** Which way the lines go (degrees from north). */
  angle: number
  /** How far apart they are (m). */
  spacing: number
  /** How far past the polygon's edge they go on (m). */
  overshoot: number
  /** How much earlier they begin (m; nothing: 0). */
  leadIn?: number
  /** Whether it is flown over a second time, across. */
  cross?: boolean
  /** Whether it goes round and round inwards, and not in lines. */
  spiral?: boolean
  /** How wide a corridor along the points is flown, and not the polygon (m; 0 or nothing: the polygon). */
  corridor?: number
  /** Where it begins (nothing: wherever it comes). */
  start?: typeof SURVEY_STARTS[number]
  /** Where home is, for one that begins there. */
  home?: Position | null
}

/** How a polygon is flown over. */
export interface SurveyPlan extends SurveyShape {
  /** The height above home (m). */
  altitude: number
  /** How often the camera takes a picture (m; 0: not at all). */
  trigger: number
  /** Whether the mission begins with a takeoff and ends with a return. */
  takeoff: boolean
  /** How fast it is flown (m/s; 0 or nothing: as the vehicle is set up). */
  speed?: number
  /** Which way the vehicle looks all the time (degrees; below 0 or nothing: as it is set up). */
  heading?: number
  /** In how many flights, each with a takeoff and a return (nothing: one). */
  split?: number
  /** What takes the pictures (nothing: the distance flown). */
  shutter?: typeof SURVEY_SHUTTERS[number]
  /** The servo that takes them. */
  servo?: number
  /** Where it goes for that (µs). */
  pwm?: number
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

/** MAV_CMD_DO_DIGICAM_CONTROL, MAV_CMD_DO_REPEAT_SERVO, MAV_CMD_CONDITION_YAW and MAV_CMD_DO_CHANGE_SPEED. */
const DIGICAM = 203
const SERVO = 184
const YAW = 115
const SPEED = 178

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
 * The lines over a polygon, one way round: each back the other way.
 *
 * @param polygon the polygon's corners
 * @param shape how
 * @param way which of the four ways round: whether the last line is first, and whether the lines are turned
 * @param way.last whether the last line is first
 * @param way.turned whether the lines are turned
 * @returns the lines
 */
function gridLines(polygon: readonly Position[], shape: SurveyShape, way: { last: boolean, turned: boolean }): Position[][] {
  const { angle, spacing, overshoot } = shape
  const origin = polygon[0]!
  const corners = polygon.map(corner => flatten(origin, angle, corner))
  const lines = linesOver(corners, spacing).map(across => stretches(corners, across, overshoot)).filter(line => line.length > 0)

  return (way.last ? lines.toReversed() : lines).flatMap((line, i) => (
    (i % 2 === 0) === way.turned ? line.toReversed().map(([a, b]) => [b, a]) : line
  )).map(line => line.map(point => unflatten(origin, angle, point)))
}

/** The four ways round. */
const WAYS = [false, true].flatMap(last => [false, true].map(turned => ({ last, turned })))

/**
 * The lines that begin nearest to a place.
 *
 * @param polygon the polygon's corners
 * @param shape how
 * @param from the place (null: any)
 * @returns the lines
 */
function linesFrom(polygon: readonly Position[], shape: SurveyShape, from: Position | null): Position[][] {
  const ways = WAYS.map(way => gridLines(polygon, shape, way))
  const far = (lines: Position[][]): number => (from === null ? 0 : distanceBetween(from, lines[0]?.[0] ?? from))

  return ways.reduce((best, lines) => (far(lines) < far(best) ? lines : best))
}

/** Where a survey begins: its corners, each the most north or south, and east or west. */
const STARTS: Readonly<Record<string, { lat: typeof Math.max, lon: typeof Math.max }>> = {
  northWest: { lat: Math.max, lon: Math.min }, northEast: { lat: Math.max, lon: Math.max },
  southWest: { lat: Math.min, lon: Math.min }, southEast: { lat: Math.min, lon: Math.max },
}

/**
 * The place a survey begins near.
 *
 * @param polygon the polygon's corners
 * @param shape how it is flown
 * @returns the place, or null for wherever it comes
 */
function startOf(polygon: readonly Position[], shape: SurveyShape): Position | null {
  const corner = STARTS[String(shape.start)]
  const home = shape.start === 'home' ? shape.home ?? null : null

  return corner === undefined
    ? home
    : { lat: corner.lat(...polygon.map(({ lat }) => lat)), lon: corner.lon(...polygon.map(({ lon }) => lon)) }
}

/**
 * The line beside another.
 *
 * @param line the line, as points
 * @param by how far to its right (m)
 * @returns the line
 */
function beside(line: readonly Flat[], by: number): Flat[] {
  const turns = line.slice(1).map((to, i) => Math.atan2(to.across - line[i]!.across, to.along - line[i]!.along))

  return line.map((point, i) => {
    const [before, after] = [turns[i - 1] ?? turns[i]!, turns[i] ?? turns[i - 1]!]
    // (at a bend the point goes further, so that the line stays as far away; not for ever further at a sharp one)
    const [x, y] = [Math.cos(before) + Math.cos(after), Math.sin(before) + Math.sin(after)]
    const bend = Math.atan2(y, x)
    const far = by / Math.max(0.4, Math.cos(bend - before))

    return { along: point.along - far * Math.sin(bend), across: point.across + far * Math.cos(bend) }
  })
}

/**
 * The lines along a corridor: the points of the polygon as a line, flown up and down.
 *
 * @param points the points
 * @param shape how
 * @returns the lines
 */
function corridorLines(points: readonly Position[], shape: SurveyShape): Position[][] {
  const line = points.map(point => flatten(points[0]!, 0, point))
  const count = Math.max(1, Math.min(MAX_LINES, Math.ceil(Number(shape.corridor) / shape.spacing - ROUNDING)))

  return Array.from({ length: count }, (_, i) => {
    const own = beside(line, (i - (count - 1) / 2) * shape.spacing).map(point => unflatten(points[0]!, 0, point))

    return i % 2 === 0 ? own : own.toReversed()
  })
}

/**
 * A line begun earlier, for a vehicle that needs a way to be on it.
 *
 * @param line the line
 * @param leadIn how much earlier (m)
 * @returns the line
 */
function ledIn(line: Position[], leadIn: number): Position[] {
  const [first, second] = line

  return leadIn > 0 ? [offsetPlace(first!, leadIn, bearingBetween(second!, first!)), ...line.slice(1)] : line
}

/**
 * The rounds of a spiral: the polygon smaller and smaller, about its middle.
 *
 * @param polygon the polygon's corners
 * @param shape how
 * @returns the rounds
 */
function spiralRounds(polygon: readonly Position[], shape: SurveyShape): Position[][] {
  const from = startOf(polygon, shape) ?? polygon[0]!
  const far = polygon.map(corner => distanceBetween(from, corner))
  const first = far.indexOf(Math.min(...far))
  const corners = [...polygon.slice(first), ...polygon.slice(0, first)].map(corner => flatten(polygon[0]!, 0, corner))
  const middle = (of: keyof Flat): number => corners.reduce((sum, corner) => sum + corner[of], 0) / corners.length
  const centre = { along: middle('along'), across: middle('across') }
  // (the edge farthest from the middle: the rounds are nowhere farther apart than they may be)
  const widest = Math.max(...corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length]!
    const twice = (b.along - a.along) * (centre.across - a.across) - (b.across - a.across) * (centre.along - a.along)

    return Math.abs(twice) / Math.max(1e-6, Math.hypot(b.along - a.along, b.across - a.across))
  }))
  const count = Math.min(MAX_LINES, Math.ceil(widest / shape.spacing - 0.5))

  return Array.from({ length: Math.max(1, count) }, (_, i) => {
    const size = Math.max(0, 1 - (i + 0.5) * shape.spacing / widest)

    return [...corners, corners[0]!].map(({ along, across }) => unflatten(polygon[0]!, 0, {
      along: centre.along + (along - centre.along) * size, across: centre.across + (across - centre.across) * size,
    }))
  })
}

/**
 * The lines of a grid, and those across them.
 *
 * @param polygon the polygon's corners
 * @param shape how
 * @returns the lines
 */
function crossedLines(polygon: readonly Position[], shape: SurveyShape): Position[][] {
  const lines = linesFrom(polygon, shape, startOf(polygon, shape))
  const across = shape.cross ? linesFrom(polygon, { ...shape, angle: shape.angle + 90 }, lines.at(-1)?.at(-1) ?? null) : []

  return [...lines, ...across]
}

/**
 * What a polygon is flown over in.
 *
 * @param polygon the polygon's corners
 * @param shape how
 * @returns the lines, or the rounds
 */
function grids(polygon: readonly Position[], shape: SurveyShape): Position[][] {
  return shape.spiral ? spiralRounds(polygon, shape) : crossedLines(polygon, shape)
}

/**
 * The lines a survey is flown along.
 *
 * @param polygon the polygon's corners (the points of a corridor)
 * @param shape how
 * @returns the lines (none for too few corners, or a spacing that is none)
 */
export function surveyLines(polygon: readonly Position[], shape: SurveyShape): Position[][] {
  const [least, over] = Number(shape.corridor) > 0 ? [2, corridorLines] as const : [3, grids] as const
  const lines = polygon.length >= least && shape.spacing > 0 ? over(polygon, shape) : []

  return lines.map(line => ledIn(line, Number(shape.leadIn)))
}

/**
 * The places a survey is flown through.
 *
 * @param polygon the polygon's corners
 * @param shape how
 * @returns the places
 */
export function surveyRoute(polygon: readonly Position[], shape: SurveyShape): Position[] {
  return surveyLines(polygon, shape).flat()
}

/**
 * An item.
 *
 * @param command its command
 * @param fields what it has
 * @returns the item
 */
export function missionItem(command: number, fields: Partial<BareItem>): BareItem {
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
  return places.map(({ lat, lon }) => missionItem(WAYPOINT, {
    lat: Math.round(lat * 1e7) / 1e7, lon: Math.round(lon * 1e7) / 1e7, alt, p4: null,
  }))
}

/**
 * The places along a line where pictures are taken.
 *
 * @param line the line
 * @param every how far apart (m)
 * @returns the places, the line's own among them
 */
function pictureStops(line: readonly Position[], every: number): Position[] {
  return line.flatMap((from, i) => {
    const to = line[i + 1]
    const count = to === undefined ? 1 : Math.max(1, Math.ceil(distanceBetween(from, to) / every))

    return Array.from({ length: count }, (_, n) => offsetPlace(from, n * every, to ? bearingBetween(from, to) : 0))
  })
}

/** The item that takes a picture, by what takes it. */
const TAKES: Readonly<Record<string, (plan: SurveyPlan) => BareItem>> = {
  camera: () => missionItem(DIGICAM, { lat: 1 }),
  servo: plan => missionItem(SERVO, { p1: Number(plan.servo), p2: Number(plan.pwm), p3: 1, p4: 1 }),
}

/**
 * The waypoints of a line, each with the way the vehicle looks.
 *
 * @param line the line
 * @param plan the survey
 * @returns the items
 */
function lineItems(line: readonly Position[], plan: SurveyPlan): BareItem[] {
  const take = plan.trigger > 0 ? TAKES[String(plan.shutter)] : undefined
  const [places, takes] = take ? [pictureStops(line, plan.trigger), [take(plan)]] : [line, []]
  const { heading } = { heading: -1, ...plan }
  const looks = heading >= 0 ? [missionItem(YAW, { p1: heading, p4: 0 })] : []

  return waypointsAt(places, plan.altitude).flatMap(one => [one, ...looks, ...takes])
}

/**
 * Items, with the camera triggered by the distance flown from the first on, when that is what takes the pictures.
 *
 * @param items the items
 * @param plan the survey
 * @returns the items
 */
function triggered(items: BareItem[], plan: SurveyPlan): BareItem[] {
  const trigger = (p1: number): BareItem => missionItem(TRIGGER, { p1, p3: Number(p1 > 0) })

  return plan.trigger <= 0 || String(plan.shutter) in TAKES
    ? items
    : [items[0]!, trigger(plan.trigger), ...items.slice(1), trigger(0)]
}

/**
 * The items of some of a survey's lines.
 *
 * @param lines the lines
 * @param plan the survey
 * @returns the items
 */
function partItems(lines: readonly Position[][], plan: SurveyPlan): BareItem[] {
  const speed = Number(plan.speed) > 0 ? [missionItem(SPEED, { p1: 1, p2: Number(plan.speed), p3: -1 })] : []
  const own = lines.map(line => lineItems(line, plan))
  const flown = (plan.shutter === 'lines' ? own : [own.flat()]).flatMap(items => triggered(items, plan))
  const [first, last] = plan.takeoff ? [[missionItem(TAKEOFF, { alt: plan.altitude })], [missionItem(RTL, {})]] : [[], []]

  return [...first, ...speed, ...flown, ...last]
}

/**
 * The items of a survey.
 *
 * @param polygon the polygon's corners
 * @param plan how it is flown
 * @returns the items (none when there is no route)
 */
export function surveyItems(polygon: readonly Position[], plan: SurveyPlan): BareItem[] {
  const lines = surveyLines(polygon, plan)
  const parts = Math.max(1, Math.min(lines.length, Math.round(Number(plan.split ?? 1))))
  const size = Math.ceil(lines.length / parts)

  return Array.from({ length: parts }, (_, i) => lines.slice(i * size, (i + 1) * size))
    .filter(part => part.length > 0).flatMap(part => partItems(part, plan))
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
 * @param lines the lines it is flown along (surveyLines)
 * @param trigger how often the camera takes a picture (m; 0: not at all)
 * @returns the figures
 */
export function surveyFigures(polygon: readonly Position[], lines: readonly Position[][], trigger: number): SurveyFigures {
  const route = lines.flat()
  const distance = route.slice(1).reduce((sum, at, i) => sum + distanceBetween(route[i]!, at), 0)
  const pictures = trigger > 0 && route.length > 0 ? Math.floor(distance / trigger) + 1 : 0

  return { area: areaOf(polygon), distance, lines: lines.length, pictures }
}
