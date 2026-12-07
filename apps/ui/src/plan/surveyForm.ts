// The survey that is thought of: what is asked for, what is flown for it, and what it comes to. Pure.
import {
  type Position, type SurveyFigures, cameraSpacing, surveyFigures, surveyRoute,
} from '@flight-deck/mission'
import { CAMERAS } from './cameras'

/** The numbers asked for of every survey. */
export const COMMON_FIELDS = ['altitude', 'angle', 'overshoot'] as const

/** Those of a survey of so many metres. */
export const GRID_FIELDS = ['spacing', 'trigger'] as const

/** Those of a survey for a camera. */
export const CAMERA_FIELDS = ['sensorWidth', 'sensorHeight', 'focal', 'overlap', 'sidelap'] as const

/** A number asked for. */
export type SurveyField = typeof COMMON_FIELDS[number] | typeof GRID_FIELDS[number] | typeof CAMERA_FIELDS[number] | 'speed'

/** What is asked for. */
export interface SurveyForm {
  /** The camera's name, `own` for one whose numbers are given, or `none` for a survey of so many metres. */
  camera: string
  /** Whether it begins with a takeoff and ends with a return. */
  takeoff: boolean
  /** The numbers. */
  numbers: Record<SurveyField, number>
}

/** What is asked for at first. */
export const FIRST_FORM: SurveyForm = {
  camera: 'own', takeoff: true,
  numbers: {
    altitude: 50, angle: 0, overshoot: 0, spacing: 30, trigger: 0, sensorWidth: 13.2, sensorHeight: 8.8, focal: 8.8, overlap: 75,
    sidelap: 65, speed: 5,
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
 * @returns the form
 */
export function withCamera(form: SurveyForm, name: string): SurveyForm {
  const { focal, sensorWidth, sensorHeight } = CAMERAS.get(name) ?? form.numbers

  return { ...form, camera: name, numbers: { ...form.numbers, focal, sensorWidth, sensorHeight } }
}

/**
 * How much ground a pixel of the chosen camera shows.
 *
 * @param form the form
 * @returns centimetres, or null
 */
function resolutionOf(form: SurveyForm): number | null {
  const camera = CAMERAS.get(form.camera)

  return camera === undefined ? null : camera.sensorWidth * form.numbers.altitude / camera.focal / camera.pixels * 100
}

/**
 * The survey a form asks for.
 *
 * @param polygon the polygon's corners
 * @param form the form
 * @returns the survey
 */
export function surveyOf(polygon: readonly Position[], form: SurveyForm): SurveyOutcome {
  const { numbers } = form
  const { spacing, trigger } = form.camera === 'none' ? numbers : cameraSpacing(numbers, numbers.altitude)
  const route = surveyRoute(polygon, { angle: numbers.angle, overshoot: numbers.overshoot, spacing })
  const figures = surveyFigures(polygon, route, trigger)

  return { ...figures, route, spacing, seconds: figures.distance / numbers.speed, resolution: resolutionOf(form) }
}

/**
 * Reads a stored form.
 *
 * @param raw what is stored
 * @returns the form, or undefined when it is none
 */
export function formSetting(raw: unknown): SurveyForm | undefined {
  const stored = raw as SurveyForm | null
  const sound = Object.keys(FIRST_FORM.numbers).every(name => Number.isFinite(stored?.numbers?.[name as SurveyField]))

  return sound && typeof stored!.camera === 'string' ? { ...stored!, takeoff: stored!.takeoff === true } : undefined
}
