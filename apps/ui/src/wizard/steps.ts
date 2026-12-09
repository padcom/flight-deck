// The wizard's steps: those of ArduPilot's Methodic Configurator for a multicopter (steps.json, which tools/methodic/steps.py
// writes), and Flight Deck's own pages where a step is done. Their words are Methodic Configurator's, in English. Pure.
import FILE from './steps.json'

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

/** The phases, in order. */
export const PHASES: readonly Phase[] = FILE.phases

/** The steps, in order. */
export const STEPS: readonly Step[] = PHASES.flatMap(({ steps }) => steps)

/** The first page of the wizard: what the vehicle is made of. */
export const PARTS_PAGE = 'parts'

/** Where Methodic Configurator is. */
export const SOURCE = FILE.source

/** What there is to read about it. */
export const GUIDES = {
  guide: 'https://ardupilot.github.io/MethodicConfigurator/TUNING_GUIDE_ArduCopter',
  manual: 'https://ardupilot.github.io/MethodicConfigurator/USERMANUAL',
  project: SOURCE,
} as const

/** The pages of Setup and Config where a step is done, by the step's number. */
export const STEP_PAGES: Readonly<Record<string, readonly string[]>> = {
  '05': ['setup.serial-ports'],
  '06': ['setup.radio-calibration', 'setup.channel-actions'],
  '07': ['setup.serial-ports'],
  '08': ['setup.serial-ports'],
  '09': ['setup.battery-monitor'],
  '10': ['setup.battery-monitor'],
  '11': ['setup.frame-type', 'setup.servo-output'],
  '14': ['setup.motor-test'],
  '16': ['setup.accel-calibration'],
  '17': ['setup.accel-calibration'],
  '19': ['setup.compass'],
  '21': ['config.onboard-osd'],
  '22': ['setup.flight-modes'],
  '24': ['setup.failsafe', 'config.geofence'],
  '27': ['config.extended-tuning'],
  '33': ['config.mavftp'],
  '35': ['config.mavftp'],
  '67': ['setup.optical-flow'],
}

/**
 * The pages where a step is done.
 *
 * @param id the step
 * @returns the pages
 */
export const pagesOf = (id: string): readonly string[] => STEP_PAGES[id.slice(0, 2)] ?? []

/**
 * A step by its name.
 *
 * @param id the name
 * @returns the step, if there is one
 */
export const stepById = (id: string | null): Step | undefined => STEPS.find(step => step.id === id)

/** The multicopters (MAV_TYPE). */
const MULTICOPTERS = [2, 3, 13, 14, 15, 29, 35]

/**
 * Whether the wizard is for a vehicle.
 *
 * @param type its MAV_TYPE; null: none is heard, and the steps can be read
 * @returns true when it is
 */
export const isFor = (type: number | null): boolean => type === null || MULTICOPTERS.includes(type)
