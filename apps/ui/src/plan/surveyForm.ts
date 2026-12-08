// The survey that is thought of: what is asked for, what is flown for it, and what it comes to. Pure.
import {
  type Position, SURVEY_SHUTTERS, SURVEY_STARTS, type SurveyFigures, type SurveyPlan, type SurveyShape, type Wall, cameraSpacing,
  distanceBetween,
  surveyFigures,
  surveyFootprints,
  surveyLines,
  wallLines,
} from '@flight-deck/mission'
import { type OwnCameras, cameraOf } from './cameras'

/** The numbers asked for of every survey. */
export const COMMON_FIELDS = [
  'altitude', 'angle', 'overshoot', 'overshoot2', 'leadIn', 'leadIn2', 'lanes', 'corridor', 'heading', 'delay', 'split',
] as const

/** Those of a spiral. */
export const SPIRAL_FIELDS = ['laps', 'clockwiseLaps'] as const

/** Those of a servo that takes the pictures. */
export const SERVO_FIELDS = ['servo', 'pwm', 'pwm2', 'cycle'] as const

/** Those of a survey of so many metres. */
export const GRID_FIELDS = ['spacing', 'trigger'] as const

/** Those of a wall, in place of those of every survey. */
export const WALL_FIELDS = [
  'facade', 'base', 'height', 'first', 'slope', 'tilt', 'benches', 'berm', 'toeRuns', 'toeTilt', 'delay', 'split',
] as const

/** Those of a wall without a camera. */
export const WALL_GRID_FIELDS = ['wallStep', 'trigger'] as const

/** Those of a survey for a camera. */
export const CAMERA_FIELDS = ['sensorWidth', 'sensorHeight', 'focal', 'overlap', 'sidelap'] as const

/** A number asked for. */
export type SurveyField = typeof COMMON_FIELDS[number] | typeof SERVO_FIELDS[number] | typeof GRID_FIELDS[number]
  | typeof CAMERA_FIELDS[number] | typeof SPIRAL_FIELDS[number] | typeof WALL_FIELDS[number]
  | typeof WALL_GRID_FIELDS[number] | 'speed' | 'pixels'

/** What is asked for. */
export interface SurveyForm {
  /** The camera's name, `own` for one whose numbers are given, or `none` for a survey of so many metres. */
  camera: string
  /** Whether it begins with a takeoff and ends with a return. */
  takeoff: boolean
  /** Whether it is flown across too. */
  cross: boolean
  /** Whether it goes round and round inwards, and not in lines. */
  spiral: boolean
  /** Whether it is of a wall along the points, and not of the ground. */
  wall: boolean
  /** Whether more pictures are taken at a wall's corners. */
  corners: boolean
  /** Whether it goes back along the wall at the end. */
  back: boolean
  /** Which side of the wall's line it is flown on. */
  side: Wall['side']
  /** Whether the camera is turned: the long side of its pictures along the flight. */
  turned: boolean
  /** Whether the mission sets the speed. */
  setSpeed: boolean
  /** Whether a spiral begins on the edge. */
  edge: boolean
  /** Whether the waypoints are joined by curves. */
  spline: boolean
  /** Whether it ends with a landing at home. */
  land: boolean
  /** Whether the ground each picture shows is drawn. */
  footprints: boolean
  /** Where it begins. */
  start: NonNullable<SurveyShape['start']>
  /** What takes the pictures. */
  shutter: NonNullable<SurveyPlan['shutter']>
  /** The numbers. */
  numbers: Record<SurveyField, number>
}

/** What is asked for at first. */
export const FIRST_FORM: SurveyForm = {
  camera: 'own', takeoff: true, cross: false, spiral: false, turned: false, setSpeed: false, edge: false,
  spline: false, land: false, footprints: false, wall: false, corners: false, back: false, side: 'left',
  start: 'any', shutter: 'distance',
  numbers: {
    altitude: 50, angle: 0, overshoot: 0, spacing: 30, trigger: 0, sensorWidth: 13.2, sensorHeight: 8.8, focal: 8.8, overlap: 75,
    sidelap: 65, speed: 5, leadIn: 0, corridor: 0, heading: -1, split: 1, servo: 9, pwm: 1900, pwm2: 1100, cycle: 1,
    overshoot2: -1, leadIn2: -1, lanes: 0, delay: 0, laps: 0, clockwiseLaps: 0, pixels: 0,
    facade: 15, base: 0, height: 20, first: 5, slope: 90, tilt: -1, benches: 1, berm: 5, toeRuns: 0,
    toeTilt: 10, wallStep: 5,
  },
}

/** A survey. */
export interface SurveyOutcome extends SurveyFigures {
  /** The places it is flown through. */
  route: Position[]
  /** How far apart the lines are (m). */
  spacing: number
  /** How long it is flown for (s). */
  seconds: number
  /** How much ground a pixel shows (cm), or null when the camera's pixels are not known. */
  resolution: number | null
  /** How much ground a picture shows across the flight and along it (m), or null without a camera. */
  footprint: [number, number] | null
  /** The ground each picture shows, when it is to be drawn. */
  footprints: Position[][]
  /** How long it is between pictures (s; 0: there are none). */
  every: number
  /** How short an exposure must be for a picture that is sharp to half a pixel (1/s), or null when that can't be said. */
  shutter: number | null
  /** How wide a fixed wing's turn is (m), banked by 45 degrees. */
  turn: number
}

/**
 * The form with a camera chosen.
 *
 * @param form the form
 * @param name the camera's name, `own` or `none`
 * @param own the user's own cameras
 * @returns the form
 */
export function withCamera(form: SurveyForm, name: string, own?: OwnCameras): SurveyForm {
  const { focal, sensorWidth, sensorHeight, pixels } = cameraOf(name, own) ?? form.numbers

  return { ...form, camera: name, numbers: { ...form.numbers, focal, sensorWidth, sensorHeight, pixels } }
}

/**
 * The numbers of a survey, as its camera is mounted.
 *
 * @param form the survey
 * @returns the numbers
 */
function turnedNumbers(form: SurveyForm): SurveyForm['numbers'] {
  const { sensorWidth, sensorHeight } = form.numbers

  return form.turned ? { ...form.numbers, sensorWidth: sensorHeight, sensorHeight: sensorWidth } : form.numbers
}

/**
 * How far what is taken is from the camera.
 *
 * @param form the form
 * @returns metres
 */
function awayOf(form: SurveyForm): number {
  return form.wall ? form.numbers.facade : form.numbers.altitude
}

/**
 * How much ground a pixel of the chosen camera shows.
 *
 * @param form the form
 * @param own the user's own cameras
 * @returns centimetres, or null
 */
function resolutionOf(form: SurveyForm, own?: OwnCameras): number | null {
  const { sensorWidth, focal, pixels } = cameraOf(form.camera, own) ?? form.numbers

  return form.camera === 'none' || pixels <= 0 ? null : sensorWidth * awayOf(form) / focal / pixels * 100
}

/**
 * The pictures of a survey.
 *
 * @param form the form
 * @param lines the lines it is flown along
 * @param trigger how often a picture is taken (m)
 * @returns what each shows
 */
function picturesOf(
  form: SurveyForm, lines: readonly Position[][], trigger: number,
): Pick<SurveyOutcome, 'footprint' | 'footprints' | 'every'> {
  const { sensorWidth, sensorHeight, focal, heading, speed } = turnedNumbers(form)
  const [across, along] = [sensorWidth, sensorHeight].map(side => side * awayOf(form) / focal) as [number, number]
  const camera = form.camera !== 'none'

  return {
    footprint: camera ? [across, along] : null,
    footprints: [camera, form.footprints, !form.wall].every(Boolean)
      ? surveyFootprints(lines, { trigger, heading, across, along })
      : [],
    every: trigger / speed,
  }
}

/**
 * The plan of a survey's lines.
 *
 * @param form the form
 * @returns the plan, but for where home is
 */
function shapeOf(form: SurveyForm): SurveyShape & { trigger: number } {
  const numbers = turnedNumbers(form)
  const { spacing, trigger } = form.camera === 'none' ? numbers : cameraSpacing(numbers, numbers.altitude)
  const { cross, start, spiral, edge } = form

  return { ...numbers, spacing, trigger, cross, start, spiral, edge }
}

/**
 * The wall a form asks for.
 *
 * @param form the form
 * @returns the wall
 */
export function wallOf(form: SurveyForm): Wall {
  const numbers = turnedNumbers(form)
  // (what is between the lines of a survey of the ground is along a wall's, and the other way round)
  const { spacing, trigger } = cameraSpacing(numbers, numbers.facade)
  const own = form.camera === 'none' ? { step: numbers.wallStep, trigger: numbers.trigger } : { step: trigger, trigger: spacing }

  return { ...numbers, ...own, distance: numbers.facade, side: form.side, corners: form.corners, back: form.back }
}

/**
 * How often a picture is taken.
 *
 * @param form the form
 * @param trigger how often there is a picture or a waypoint (m)
 * @returns metres; 0 when there are none
 */
function takenEvery(form: SurveyForm, trigger: number): number {
  return form.shutter === 'waypoints' ? 0 : trigger
}

/**
 * The lines a form asks for, and how far apart they and the pictures are.
 *
 * @param points the polygon's corners, or the wall's points
 * @param form the form
 * @param home where home is
 * @returns them
 */
function flownOf(
  points: readonly Position[], form: SurveyForm, home: Position | null,
): { lines: Position[][], spacing: number, trigger: number } {
  if (form.wall) {
    const wall = wallOf(form)

    const lines = wallLines(points, wall).map(({ places }) => places)

    return { lines, spacing: wall.step, trigger: takenEvery(form, wall.trigger) }
  }
  const shape = shapeOf(form)

  return { lines: surveyLines(points, { ...shape, home }), spacing: shape.spacing, trigger: takenEvery(form, shape.trigger) }
}

/**
 * The area of a wall.
 *
 * @param points its points
 * @param form the form
 * @returns square metres
 */
function wallArea(points: readonly Position[], form: SurveyForm): number {
  const { numbers } = form
  const long = points.slice(1).reduce((sum, to, i) => sum + distanceBetween(points[i]!, to), 0)

  return long * numbers.height * numbers.benches / Math.sin(numbers.slope * Math.PI / 180)
}

/** Gravity (m/s²). */
const GRAVITY = 9.808

/**
 * The survey a form asks for.
 *
 * @param polygon the polygon's corners
 * @param form the form
 * @param home where home is
 * @param own the user's own cameras
 * @returns the survey
 */
export function surveyOf(
  polygon: readonly Position[], form: SurveyForm, home: Position | null = null, own?: OwnCameras,
): SurveyOutcome {
  const { speed } = form.numbers
  const { lines, spacing, trigger } = flownOf(polygon, form, home)
  const resolution = resolutionOf(form, own)
  const figures = { ...surveyFigures(polygon, lines, trigger), ...form.wall ? { area: wallArea(polygon, form) } : {} }

  return {
    ...figures, ...picturesOf(form, lines, trigger), route: lines.flat(), spacing,
    seconds: figures.distance / speed, resolution, turn: 2 * speed ** 2 / GRAVITY,
    shutter: resolution === null ? null : Math.floor(speed * 200 / resolution),
  }
}

/**
 * Reads a stored form.
 *
 * @param raw what is stored
 * @returns the form, or undefined when it is none
 */
export function formSetting(raw: unknown): SurveyForm | undefined {
  const { camera, numbers, ...rest } = Object(raw) as SurveyForm
  const form = {
    ...FIRST_FORM, ...rest, camera, takeoff: rest.takeoff === true, numbers: { ...FIRST_FORM.numbers, ...numbers },
  }
  const sound = [
    typeof camera === 'string',
    Number.isFinite(numbers?.altitude),
    Object.values(form.numbers).every(Number.isFinite),
    SURVEY_STARTS.includes(form.start),
    SURVEY_SHUTTERS.includes(form.shutter),
    ['left', 'right'].includes(form.side),
  ].every(Boolean)

  return sound ? form : undefined
}

/**
 * What the command that makes a wall's survey is given.
 *
 * @param form the form
 * @returns its arguments
 */
function wallArgs(form: SurveyForm): Record<string, number | boolean | string> {
  const { takeoff, land, corners, back, side, shutter, setSpeed, numbers } = form
  const { step, trigger, distance } = wallOf(form)
  const asked = [...WALL_FIELDS, ...SERVO_FIELDS].filter(name => name !== 'facade').map(name => [name, numbers[name]] as const)

  return {
    ...Object.fromEntries(asked), distance, step, trigger, takeoff, land, corners, back, side, shutter,
    speed: setSpeed ? numbers.speed : 0,
  }
}

/**
 * What the command that makes the survey is given.
 *
 * @param form the form
 * @returns its arguments
 */
export function surveyArgs(form: SurveyForm): Record<string, number | boolean | string> {
  if (form.wall) {
    return wallArgs(form)
  }
  const { takeoff, cross, spiral, setSpeed, start, shutter, edge, spline, land } = form
  const numbers = turnedNumbers(form)
  const own = form.camera === 'none' ? GRID_FIELDS : CAMERA_FIELDS
  const asked = [...COMMON_FIELDS, ...SPIRAL_FIELDS, ...SERVO_FIELDS, ...own].map(name => [name, numbers[name]] as const)

  return {
    ...Object.fromEntries(asked), takeoff, cross, spiral, edge, spline, land, start, shutter, speed: setSpeed ? numbers.speed : 0,
  }
}

/** What a survey's file begins with. */
const FILE = 'Flight Deck survey'

/**
 * A survey as a file.
 *
 * @param polygon the polygon's corners
 * @param form the form
 * @returns the text
 */
export function surveyFile(polygon: readonly Position[], form: SurveyForm): string {
  return `${JSON.stringify({ file: FILE, polygon, form }, null, 2)}\n`
}

/**
 * Reads a survey's file.
 *
 * @param text the text
 * @returns the polygon and the form, or null when it is none
 */
export function readSurveyFile(text: string): { polygon: Position[], form: SurveyForm } | null {
  try {
    const { file, polygon, form } = JSON.parse(text) as { file: string, polygon: Position[], form: unknown }
    const read = formSetting(form)
    const points = polygon.map(({ lat, lon }) => ({ lat: Number(lat), lon: Number(lon) }))

    return file === FILE && read ? { polygon: points, form: read } : null
  } catch {
    return null
  }
}
