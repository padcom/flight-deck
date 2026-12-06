// A small vehicle for the tests of the parameter list's components: its parameters as the app gives them, their metadata, and
// the facts of a parameter with no draft (not part of the package's exports).
import type { FieldFacts, Metadata, ParamEntry } from '@flight-deck/param-metadata'

/** The vehicle's parameters, in its order. */
export const PARAMS: ParamEntry[] = [
  { name: 'ARMING_CHECK', value: 1, type: 'INT32' },
  { name: 'BATT_CAPACITY', value: 5200, type: 'INT32' },
  { name: 'BATT_LOW_VOLT', value: 10.5, type: 'REAL32' },
  { name: 'FENCE_ENABLE', value: 0, type: 'INT8' },
  { name: 'FENCE_RADIUS', value: 150, type: 'REAL32' },
  { name: 'RTL_ALT', value: 1500, type: 'INT32' },
  { name: 'STAT_RUNTIME', value: 400, type: 'UINT32' },
  { name: 'SYSID_THISMAV', value: 1, type: 'INT16' },
]

/** What the metadata says of some of them. */
export const METADATA: Metadata = new Map([
  ['RTL_ALT', {
    description: 'Return altitude', longDescription: 'The altitude to climb to before returning home.', units: 'cm',
    min: 200, max: 300000, user: 'standard',
  }],
  ['FENCE_ENABLE', { description: 'Fence enable', values: { 0: 'Disabled', 1: 'Enabled' }, user: 'standard' }],
  ['FENCE_RADIUS', { description: 'Circular fence radius', units: 'm', user: 'standard' }],
  ['BATT_CAPACITY', { description: 'Battery capacity', units: 'mAh', user: 'advanced' }],
  ['BATT_LOW_VOLT', { description: 'Low battery voltage', units: 'V', user: 'advanced' }],
  ['STAT_RUNTIME', { description: 'Total run time', readOnly: true }],
])

/**
 * The facts of a parameter with no draft and no write.
 *
 * @param vehicle the vehicle's value
 * @returns the facts
 */
export const idle = (vehicle: number): FieldFacts => ({ vehicle, draft: null, basis: undefined, write: 'idle' })
