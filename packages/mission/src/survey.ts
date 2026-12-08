// Surveys: a polygon flown over in parallel lines, with a camera that takes pictures every so many metres; and a circle of
// waypoints. Pure geometry on a flat earth, which all a survey of some kilometres needs.
import { definitionOf } from './catalog'
import { type Position, distanceBetween, offsetPlace } from './geometry'
import { bearingBetween } from './route'
import { FRAME_ABOVE_HOME, FRAME_OWN } from './model'
import type { BareItem } from './wire'

/** Where a survey begins: wherever it comes, near home, or at a corner. */
export const SURVEY_STARTS = ['any', 'home', 'northWest', 'northEast', 'southWest', 'southEast'] as const

/**
 * What takes a survey's pictures: the distance flown, the same on the lines only, the camera's shutter, or a servo; a servo
 * that is in one place along the lines and in another between them, or that goes to and fro along them; or nothing, where only a
 * waypoint is wanted.
 */
export const SURVEY_SHUTTERS = ['distance', 'lines', 'camera', 'servo', 'servoLines', 'servoRepeat', 'waypoints'] as const

/** The lines a polygon is flown over in. */
export interface SurveyShape {
  /** Which way the lines go (degrees from north). */
  angle: number
  /** How far apart they are (m). */
  spacing: number
  /** How far past the polygon's edge they go on (m). */
  overshoot: number
  /** How far they go on past the edge they come from at first (m; below 0 or nothing: as far). */
  overshoot2?: number
  /** How much earlier they begin (m; nothing: 0). */
  leadIn?: number
  /** How much earlier those flown back begin (m; below 0 or nothing: as much). */
  leadIn2?: number
  /** How many lines are left out between one and the next, for a vehicle that turns widely; they are flown later (nothing: 0). */
  lanes?: number
  /** Whether it is flown over a second time, across. */
  cross?: boolean
  /** Whether it goes round and round inwards, and not in lines. */
  spiral?: boolean
  /** How many rounds it goes (0 or nothing: to the middle). */
  laps?: number
  /** How many of them, the first, are flown clockwise (below 0: all). */
  clockwiseLaps?: number
  /** Whether the first round is on the polygon's edge, and not within it. */
  edge?: boolean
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
  /** Where it goes between the lines (µs). */
  pwm2?: number
  /** How long it takes to go there and back (s; nothing: 1). */
  cycle?: number
  /** How long is waited at each waypoint (s; nothing: 0). */
  delay?: number
  /** Whether the waypoints are joined by curves. */
  spline?: boolean
  /** Whether it ends with a landing at home, and not a return. */
  land?: boolean
  /** How fast it goes on after it (m/s; 0 or nothing: as fast). */
  speedAfter?: number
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
const SET_SERVO = 183
const YAW = 115
const SPEED = 178

/** MAV_CMD_NAV_WAYPOINT. */
const WAYPOINT = 16

/** MAV_CMD_NAV_SPLINE_WAYPOINT and MAV_CMD_NAV_LAND. */
const SPLINE = 82
const LAND = 21

/** How steeply a Plane takes off (degrees). */
const PITCH = 20

/** As often as a servo can be told to go to and fro. */
const ALWAYS = 999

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
 * @param past how far past the edges, at the one end and the other
 * @returns the stretches' ends
 */
function stretches(corners: readonly Flat[], across: number, past: readonly [number, number]): [Flat, Flat][] {
  const at = crossings(corners, across)

  return Array.from({ length: Math.floor(at.length / 2) }, (_, i) => [
    { along: at[2 * i]! - past[0], across }, { along: at[2 * i + 1]! + past[1], across },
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
 * A number, or another when it is none or below 0.
 *
 * @param value the number
 * @param other the other
 * @returns which
 */
function orElse(value: number | undefined, other: number): number {
  return value !== undefined && value >= 0 ? value : other
}

/**
 * Lines in the order they are flown, some left out between one and the next: the nearest that is far enough away, else the
 * farthest.
 *
 * @param lines the lines, side by side
 * @param skipped how many are left out
 * @returns the lines
 */
function skipping<T>(lines: readonly T[], skipped: number): T[] {
  const left = [...lines.keys()]
  const order: number[] = []

  while (left.length > 0) {
    const now = order.at(-1) ?? -1 - skipped
    left.sort((a, b) => Math.abs(a - now) - Math.abs(b - now))
    const next = left.findIndex(one => Math.abs(one - now) > skipped)
    order.push(...left.splice(next, 1))
  }

  return order.map(i => lines[i]!)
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
  const past = [orElse(shape.overshoot2, overshoot), overshoot] as const
  const lines = linesOver(corners, spacing).map(across => stretches(corners, across, past)).filter(line => line.length > 0)

  return skipping(way.last ? lines.toReversed() : lines, Number(shape.lanes ?? 0)).flatMap((line, i) => (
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
 * The line beside a line of places.
 *
 * @param line the places
 * @param by how far to its right (m)
 * @returns the places
 */
export function placesBeside(line: readonly Position[], by: number): Position[] {
  const origin = line[0]!

  return beside(line.map(point => flatten(origin, 0, point)), by).map(point => unflatten(origin, 0, point))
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
 * A round, flown one way or the other.
 *
 * @param corners its corners
 * @param clockwise which way
 * @returns the corners, from the same one
 */
function roundOf(corners: readonly Flat[], clockwise: boolean): Flat[] {
  const twice = corners.reduce((sum, a, i) => {
    const b = corners[(i + 1) % corners.length]!

    return sum + a.along * b.across - a.across * b.along
  }, 0)

  return (twice > 0) === clockwise ? [...corners] : [corners[0]!, ...corners.slice(1).toReversed()]
}

/**
 * How many rounds a spiral goes.
 *
 * @param widest how far the farthest edge is from the middle (m)
 * @param shape how it is flown
 * @param first how far within the edge the first round is (spacings)
 * @returns how many
 */
function roundsOf(widest: number, shape: SurveyShape, first: number): number {
  const most = Math.max(1, Math.min(MAX_LINES, Math.ceil(widest / shape.spacing - first)))

  return Number(shape.laps) > 0 ? Math.min(most, Math.round(shape.laps!)) : most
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
  const begin = shape.edge ? 0 : 0.5
  const clockwise = Number(shape.clockwiseLaps ?? 0)

  return Array.from({ length: roundsOf(widest, shape, begin) }, (_, i) => {
    const size = Math.max(0, 1 - (i + begin) * shape.spacing / widest)
    const round = roundOf(corners, clockwise < 0 || i < clockwise)

    return [...round, round[0]!].map(({ along, across }) => unflatten(polygon[0]!, 0, {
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
 * How much earlier a line begins.
 *
 * @param line the line
 * @param shape how it is flown
 * @returns metres
 */
function leadOf(line: readonly Position[], shape: SurveyShape): number {
  const own = Number(shape.leadIn ?? 0)
  const turn = (bearingBetween(line[0]!, line[1]!) - shape.angle) * Math.PI / 180

  // (there is at 0° from the lines' direction, or at 90° when they are flown across; back is at 180° or 270°)
  return Math.cos(turn) + Math.sin(turn) < 0 ? orElse(shape.leadIn2, own) : own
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

  return lines.map(line => ledIn(line, leadOf(line, shape)))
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
    // (and no -0)
    lat: Math.round(lat * 1e7) / 1e7 + 0, lon: Math.round(lon * 1e7) / 1e7 + 0, alt, p4: null,
  }))
}

/**
 * The places along a line where pictures are taken.
 *
 * @param line the line
 * @param every how far apart (m)
 * @returns the places, the line's own among them
 */
export function pictureStops(line: readonly Position[], every: number): Position[] {
  return line.flatMap((from, i) => {
    const to = line[i + 1]
    const count = to === undefined ? 1 : Math.max(1, Math.ceil(distanceBetween(from, to) / every))

    return Array.from({ length: count }, (_, n) => offsetPlace(from, n * every, to ? bearingBetween(from, to) : 0))
  })
}

/** The item that takes a picture, by what takes it. */
const TAKES: Readonly<Record<string, (plan: SurveyPlan) => BareItem[]>> = {
  camera: () => [missionItem(DIGICAM, { lat: 1 })],
  servo: plan => [missionItem(SERVO, { p1: Number(plan.servo), p2: Number(plan.pwm), p3: 1, p4: Number(plan.cycle ?? 1) })],
  waypoints: () => [],
}

/**
 * What takes each of a survey's pictures, when there is a waypoint for each.
 *
 * @param plan the survey
 * @returns the items, or undefined when there is none
 */
export function pictureItem(plan: SurveyPlan): BareItem[] | undefined {
  return plan.trigger > 0 ? TAKES[String(plan.shutter)]?.(plan) : undefined
}

/**
 * A survey's waypoints: where is waited, or joined by curves.
 *
 * @param places where they are
 * @param plan the survey
 * @returns the waypoints
 */
export function stopsAt(places: readonly Position[], plan: SurveyPlan): BareItem[] {
  const delay = Number(plan.delay ?? 0)
  const command = plan.spline && delay <= 0 ? SPLINE : WAYPOINT

  return waypointsAt(places, plan.altitude).map(one => ({ ...one, command, p1: Math.max(0, delay) }))
}

/**
 * The waypoints of a line, each with the way the vehicle looks.
 *
 * @param line the line
 * @param plan the survey
 * @returns the items
 */
function lineItems(line: readonly Position[], plan: SurveyPlan): BareItem[] {
  const take = pictureItem(plan)
  const [places, takes] = take ? [pictureStops(line, plan.trigger), take] : [line, []]
  const { heading } = { heading: -1, ...plan }
  const looks = heading >= 0 ? [missionItem(YAW, { p1: heading, p4: 0 })] : []

  return stopsAt(places, plan).flatMap(one => [one, ...looks, ...takes])
}

/**
 * The items that begin and end the pictures by the distance flown.
 *
 * @param plan the survey
 * @returns the two; none for no pictures
 */
function byDistance(plan: SurveyPlan): BareItem[] {
  return plan.trigger > 0 ? [plan.trigger, 0].map(p1 => missionItem(TRIGGER, { p1, p3: Number(p1 > 0) })) : []
}

/** The items that begin and end the pictures, by what takes them. */
const BEGIN_END: Readonly<Record<string, (plan: SurveyPlan) => BareItem[]>> = {
  distance: byDistance,
  lines: byDistance,
  servoLines: ({ servo, pwm, pwm2 }) => [pwm, pwm2].map(to => missionItem(SET_SERVO, { p1: Number(servo), p2: Number(to) })),
  servoRepeat: ({ servo, pwm, cycle }) => [ALWAYS, 0].map(times => (
    missionItem(SERVO, { p1: Number(servo), p2: Number(pwm), p3: times, p4: Number(cycle ?? 1) })
  )),
}

/**
 * The items that begin and end a survey's pictures.
 *
 * @param plan the survey
 * @returns the two; none when each picture is an item of its own
 */
function beginEnd(plan: SurveyPlan): BareItem[] {
  return BEGIN_END[plan.shutter ?? 'distance']?.(plan) ?? []
}

/**
 * The items a flight ends with.
 *
 * @param plan the survey
 * @returns the items
 */
function lastItems(plan: SurveyPlan): BareItem[] {
  const { home } = plan

  return plan.land && home ? [missionItem(LAND, { lat: home.lat, lon: home.lon, alt: 0 })] : [missionItem(RTL, {})]
}

/**
 * The items a flight begins and ends with.
 *
 * @param plan the survey
 * @returns the first and the last
 */
function endsOf(plan: SurveyPlan): [BareItem[], BareItem[]] {
  return plan.takeoff ? [[missionItem(TAKEOFF, { alt: plan.altitude, p1: PITCH })], lastItems(plan)] : [[], []]
}

/**
 * Items, with the pictures begun at the first and ended after the last.
 *
 * @param items the items
 * @param plan the survey
 * @returns the items
 */
export function triggered(items: BareItem[], plan: SurveyPlan): BareItem[] {
  const [begin, end] = beginEnd(plan)

  return begin && end ? [items[0]!, begin, ...items.slice(1), end] : items
}

/**
 * The item that sets the speed.
 *
 * @param speed how fast (m/s; 0 or nothing: it is left)
 * @returns the item, or none
 */
export function speedItems(speed: number | undefined): BareItem[] {
  return Number(speed) > 0 ? [missionItem(SPEED, { p1: 0, p2: Number(speed), p3: -1 })] : []
}

/**
 * The items of some of a survey's lines.
 *
 * @param lines the lines
 * @param plan the survey
 * @returns the items
 */
function partItems(lines: readonly Position[][], plan: SurveyPlan): BareItem[] {
  const own = lines.map(line => lineItems(line, plan))
  const whole = (plan.shutter ?? 'distance') === 'distance'
  const flown = (whole ? [own.flat()] : own).flatMap(items => triggered(items, plan))
  const [first, last] = endsOf(plan)
  const after = Number(plan.speed) > 0 ? speedItems(plan.speedAfter) : []

  return [...first, ...speedItems(plan.speed), ...flown, ...after, ...last]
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

/** The most pictures that are shown. */
const MAX_SHOWN = 1000

/**
 * The ground each of a survey's pictures shows.
 *
 * @param lines the lines it is flown along (surveyLines)
 * @param plan how often a picture is taken (m), which way the vehicle looks, and how much ground a picture shows
 * @param plan.trigger how often a picture is taken (m)
 * @param plan.heading which way the vehicle looks (degrees; below 0: along the line)
 * @param plan.across how much ground it shows across the flight (m)
 * @param plan.along how much along it (m)
 * @returns the corners of each, the first 1000
 */
export function surveyFootprints(
  lines: readonly Position[][], plan: { trigger: number, heading: number, across: number, along: number },
): Position[][] {
  if (!(plan.trigger > 0)) {
    return []
  }
  const diagonal = Math.hypot(plan.across, plan.along) / 2
  const corner = Math.atan2(plan.across, plan.along) * 180 / Math.PI
  const turns = [corner, 180 - corner, 180 + corner, -corner]
  const shown = lines.flatMap(line => {
    const way = plan.heading >= 0 ? plan.heading : bearingBetween(line[0]!, line[1]!)

    return pictureStops(line, plan.trigger).map(at => ({ at, way }))
  })

  return shown.slice(0, MAX_SHOWN).map(({ at, way }) => turns.map(turn => offsetPlace(at, diagonal, way + turn)))
}

/**
 * Which way the longest side of a polygon goes.
 *
 * @param polygon its corners
 * @returns degrees from north, below 180
 */
export function longestSide(polygon: readonly Position[]): number {
  const sides = polygon.map((from, i) => ({ from, to: polygon[(i + 1) % polygon.length]! }))
  const [longest] = sides.toSorted((a, b) => distanceBetween(b.from, b.to) - distanceBetween(a.from, a.to))

  return longest === undefined ? 0 : (bearingBetween(longest.from, longest.to) + 360) % 180
}
