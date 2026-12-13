// The wizard's steps, for each kind of vehicle: a multicopter's are ArduPilot's Methodic Configurator's (copter.json, which
// tools/methodic/steps.py writes); a plane's, a rover's and a helicopter's are written in its manner from ArduPilot's guides
// (tools/methodic/vehicles.py). Each says where in Setup and Config it is done. Their words are in English. Pure.
import COPTER from './copter.json'
import HELI from './heli.json'
import PLANE from './plane.json'
import ROVER from './rover.json'

/** A link to something to read. */
export interface StepLink {
  /** Its words. */
  text: string
  /** Where it goes. */
  url: string
}

/** A parameter a step changes. */
export interface StepChange {
  /** The parameter. */
  name: string
  /** Its value; null: it is worked out (values.ts). */
  value: number | null
  /** Why it is changed. */
  reason: string
}

/** A step. */
export interface Step {
  /** Methodic Configurator's name of it. */
  id: string
  /** Its title. */
  title: string
  /** Why it is done. */
  why: string
  /** Why it is done then. */
  now: string
  /** How needed it is (percent). */
  need: number
  /** What else to know ('' for nothing). */
  note: string
  /** What has to be done before it, away from the wizard ('' for nothing). */
  before: string
  /** What there is to read. */
  links: StepLink[]
  /** The scripts the vehicle needs for it. */
  scripts: { url: string, name: string }[]
  /** What it changes. */
  changes: StepChange[]
  /** The parameters it is about. */
  params: string[]
  /** The pages of Setup and Config where it is done. */
  pages: string[]
  /** How its values are worked out (values.ts; '' for none). */
  rule: string
  /** The assistant that helps with it ('planeServos'; '' or none: none). */
  assistant?: string
  /** The kind of vehicle it is only for, within its kind ('quadplane': a plane with Q_ENABLE on); '' or none: every one. */
  when?: string
}

/** Some steps that go together. */
export interface Phase {
  /** Its name. */
  name: string
  /** Whether it can be left out. */
  optional: boolean
  /** Its steps. */
  steps: Step[]
}

/** The kinds of vehicle the wizard is for. */
export const KINDS = ['copter', 'plane', 'rover', 'heli'] as const

/** A kind of vehicle the wizard is for. */
export type Kind = typeof KINDS[number]

/** The phases of each kind, in order. */
const PHASES: Readonly<Record<Kind, readonly Phase[]>> = {
  copter: COPTER.phases, plane: PLANE.phases, rover: ROVER.phases, heli: HELI.phases,
}

/**
 * The phases of a kind of vehicle, in order.
 *
 * @param kind the kind
 * @returns the phases
 */
export const phasesOf = (kind: Kind): readonly Phase[] => PHASES[kind]

/**
 * The steps of a kind of vehicle, in order.
 *
 * @param kind the kind
 * @returns the steps
 */
export const stepsOf = (kind: Kind): readonly Step[] => PHASES[kind].flatMap(({ steps }) => steps)

/**
 * The phases of a kind of vehicle as this vehicle has them: without the steps for vehicles it is not.
 *
 * @param kind the kind
 * @param is what more the vehicle is ('quadplane')
 * @returns the phases
 */
export function phasesFor(kind: Kind, is: readonly string[]): Phase[] {
  return PHASES[kind].map(phase => ({ ...phase, steps: phase.steps.filter(({ when }) => !when || is.includes(when)) }))
}

/**
 * What more a vehicle is, for the steps only some vehicles of its kind have.
 *
 * @param qEnable its Q_ENABLE (undefined: not known)
 * @param vtol whether the wizard was told it takes off vertically ('yes', 'no' or '')
 * @returns it: 'quadplane' or nothing
 */
export const vehicleIs = (qEnable: number | undefined, vtol: string): string[] => (
  (qEnable ?? 0) > 0 || vtol === 'yes' ? ['quadplane'] : [])

/** Every step (their names are their kind's and their own). */
const STEPS: readonly Step[] = KINDS.flatMap(stepsOf)

/** The first page of the wizard: what the vehicle is made of. */
export const PARTS_PAGE = 'parts'

/** Where Methodic Configurator is. */
export const SOURCE = COPTER.source

/** What there is to read: Methodic Configurator's guide, manual and project, and ArduPilot's guide of each kind. */
export const GUIDES = {
  copter: 'https://ardupilot.github.io/MethodicConfigurator/TUNING_GUIDE_ArduCopter',
  plane: 'https://ardupilot.org/plane/docs/tuning-quickstart.html',
  rover: 'https://ardupilot.org/rover/docs/rover-tuning-process.html',
  heli: 'https://ardupilot.org/copter/docs/traditional-helicopter-tuning.html',
  manual: 'https://ardupilot.github.io/MethodicConfigurator/USERMANUAL',
  project: SOURCE,
} as const

/**
 * A step by its name.
 *
 * @param id the name
 * @returns the step, if there is one
 */
export const stepById = (id: string | null): Step | undefined => STEPS.find(step => step.id === id)

/**
 * The kind a step is of.
 *
 * @param id the step's name
 * @returns its kind, if there is a step of that name
 */
export const kindOfStep = (id: string): Kind | undefined => KINDS.find(kind => stepsOf(kind).some(step => step.id === id))

/** The MAV_TYPEs of each kind. */
const TYPES: Readonly<Record<Kind, readonly number[]>> = {
  copter: [2, 3, 13, 14, 15, 29, 35],
  heli: [4],
  plane: [1, 19, 20, 21, 22, 23, 24, 25],
  rover: [10, 11],
}

/**
 * The kind of vehicle the wizard is for: the one connected's, or the one chosen when none is.
 *
 * @param type the connected vehicle's MAV_TYPE (null: none is heard)
 * @param chosen the kind chosen ('' for none: a multicopter)
 * @returns the kind; undefined: the wizard is not for that vehicle
 */
export function kindOf(type: number | null, chosen: string): Kind | undefined {
  if (type === null) {
    return KINDS.find(kind => kind === chosen) ?? 'copter'
  }

  return KINDS.find(kind => TYPES[kind].includes(type))
}
