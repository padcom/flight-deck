// Made-up parameters for the forms sample, with metadata in the shape @flight-deck/param-metadata reads from ArduPilot's files
// (the words stand in for a downloaded apm.pdef.xml: data, not the gallery's own text). The sample holds the facts of each one as
// an app would: the vehicle's value, the draft, and a write that the "vehicle" reads back at once.
import type { FieldFacts, ParamMeta } from '@flight-deck/param-metadata'

/** A parameter of the sample: its name, type, metadata and the vehicle's value. */
export interface DemoParam {
  /** The parameter's name. */
  id: string
  /** Its type on the vehicle. */
  type: string
  /** What is known of it. */
  meta: ParamMeta
  /** What the vehicle holds at first. */
  value: number
}

/** A number with a range and a unit, a choice, a bitmask and one the vehicle sets itself. */
export const DEMO_PARAMS: DemoParam[] = [
  {
    id: 'RTL_ALT',
    type: 'INT32',
    value: 1500,
    meta: { description: 'Return altitude', units: 'cm', min: 200, max: 30000, increment: 100 },
  },
  {
    id: 'FS_THR_ENABLE',
    type: 'INT8',
    value: 1,
    meta: { description: 'Throttle failsafe', values: { 0: 'Disabled', 1: 'Return', 2: 'Continue mission', 3: 'Land' } },
  },
  {
    id: 'ARMING_CHECK',
    type: 'INT32',
    value: 1,
    meta: { description: 'Arming checks', bits: { 0: 'All', 1: 'Barometer', 2: 'Compass', 3: 'GPS lock', 4: 'INS' } },
  },
  {
    id: 'STAT_RUNTIME',
    type: 'UINT32',
    value: 86_400,
    meta: { description: 'Total run time', units: 's', readOnly: true },
  },
]

/**
 * The facts of the parameters before anything is changed: the vehicle's values, no draft.
 *
 * @param params the parameters
 * @returns the facts by name
 */
export function initialFacts(params: readonly DemoParam[]): Record<string, FieldFacts> {
  const idle = (value: number): FieldFacts => ({ vehicle: value, draft: null, basis: undefined, write: 'idle' })

  return Object.fromEntries(params.map(param => [param.id, idle(param.value)]))
}

/**
 * A draft of one parameter, over the vehicle's value it was begun on.
 *
 * @param facts the parameter's facts
 * @param draft the new value
 * @returns the facts with the draft
 */
export function drafted(facts: FieldFacts, draft: number): FieldFacts {
  return { ...facts, draft, basis: facts.basis ?? facts.vehicle, write: 'idle' }
}

/**
 * The write of a draft, which the sample's vehicle takes and reads back at once (a parameter with no draft is as it was).
 *
 * @param facts the parameter's facts
 * @returns the facts after the write
 */
export function written(facts: FieldFacts): FieldFacts {
  return facts.draft === null ? facts : { vehicle: facts.draft, draft: null, basis: undefined, write: 'verified' }
}

/**
 * The person's answer to a conflict: keep the draft, or take the vehicle's value.
 *
 * @param facts the parameter's facts
 * @param keep whether the draft is kept
 * @returns the facts after the answer
 */
export function answered(facts: FieldFacts, keep: boolean): FieldFacts {
  return keep ? { ...facts, basis: facts.vehicle } : { ...facts, draft: null, basis: undefined }
}
