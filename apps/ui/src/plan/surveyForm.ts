// The survey that is thought of: what is asked for, what is flown for it, and what it comes to. Pure.
import {
  type Position, SURVEY_SHUTTERS, SURVEY_STARTS, type SurveyFigures, type SurveyPlan, type SurveyShape, cameraSpacing,
  surveyFigures,
  surveyLines,
} from '@flight-deck/mission'
import { type OwnCameras, cameraOf } from './cameras'

/** The numbers asked for of every survey. */
export const COMMON_FIELDS = ['altitude', 'angle', 'overshoot', 'leadIn', 'corridor', 'heading', 'split'] as const

/** Those of a servo that takes the pictures. */
export const SERVO_FIELDS = ['servo', 'pwm'] as const

/** Those of a survey of so many metres. */
export const GRID_FIELDS = ['spacing', 'trigger'] as const

/** Those of a survey for a camera. */
export const CAMERA_FIELDS = ['sensorWidth', 'sensorHeight', 'focal', 'overlap', 'sidelap'] as const

/** A number asked for. */
export type SurveyField = typeof COMMON_FIELDS[number] | typeof SERVO_FIELDS[number] | typeof GRID_FIELDS[number]
  | typeof CAMERA_FIELDS[number] | 'speed'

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
  /** Whether the camera is turned: the long side of its pictures along the flight. */
  turned: boolean
  /** Whether the mission sets the speed. */
  setSpeed: boolean
  /** Where it begins. */
  start: NonNullable<SurveyShape['start']>
  /** What takes the pictures. */
  shutter: NonNullable<SurveyPlan['shutter']>
  /** The numbers. */
  numbers: Record<SurveyField, number>
}

/** What is asked for at first. */
export const FIRST_FORM: SurveyForm = {
  camera: 'own', takeoff: true, cross: false, spiral: false, turned: false, setSpeed: false, start: 'any', shutter: 'distance',
  numbers: {
    altitude: 50, angle: 0, overshoot: 0, spacing: 30, trigger: 0, sensorWidth: 13.2, sensorHeight: 8.8, focal: 8.8, overlap: 75,
    sidelap: 65, speed: 5, leadIn: 0, corridor: 0, heading: -1, split: 1, servo: 9, pwm: 1900,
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
  const { focal, sensorWidth, sensorHeight } = cameraOf(name, own) ?? form.numbers

  return { ...form, camera: name, numbers: { ...form.numbers, focal, sensorWidth, sensorHeight } }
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
 * How much ground a pixel of the chosen camera shows.
 *
 * @param form the form
 * @param own the user's own cameras
 * @returns centimetres, or null
 */
function resolutionOf(form: SurveyForm, own?: OwnCameras): number | null {
  const camera = cameraOf(form.camera, own)

  return camera === undefined ? null : camera.sensorWidth * form.numbers.altitude / camera.focal / camera.pixels * 100
}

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
  const numbers = turnedNumbers(form)
  const { spacing, trigger } = form.camera === 'none' ? numbers : cameraSpacing(numbers, numbers.altitude)
  const { cross, start, spiral } = form
  const resolution = resolutionOf(form, own)
  const lines = surveyLines(polygon, { ...numbers, spacing, cross, start, spiral, home })
  const figures = surveyFigures(polygon, lines, trigger)

  return { ...figures, route: lines.flat(), spacing, seconds: figures.distance / numbers.speed, resolution }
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
  ].every(Boolean)

  return sound ? form : undefined
}

/**
 * What the command that makes the survey is given.
 *
 * @param form the form
 * @returns its arguments
 */
export function surveyArgs(form: SurveyForm): Record<string, number | boolean | string> {
  const { takeoff, cross, spiral, setSpeed, start, shutter } = form
  const numbers = turnedNumbers(form)
  const own = form.camera === 'none' ? GRID_FIELDS : CAMERA_FIELDS
  const asked = [...COMMON_FIELDS, ...SERVO_FIELDS, ...own].map(name => [name, numbers[name]] as const)

  return { ...Object.fromEntries(asked), takeoff, cross, spiral, start, shutter, speed: setSpeed ? numbers.speed : 0 }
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
