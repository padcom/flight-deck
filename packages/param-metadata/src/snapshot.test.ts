import { expect, it } from 'vitest'
import { PARAMS, VEHICLE } from './paramList.testdata'
import { SNAPSHOT_FORMAT, type Snapshot, isSnapshot, parseSnapshot, reviewSnapshot, saveSnapshot } from './snapshot'

/**
 * The mock vehicle's parameters saved as a snapshot, read back.
 *
 * @returns the snapshot
 */
const saved = (): Snapshot => JSON.parse(saveSnapshot(PARAMS, { ...VEHICLE }, new Date('2026-11-07T12:00:00Z'))) as Snapshot

it('saves the parameters with the vehicle and the time', () => {
  const s = saved()

  expect(s.format).toBe(SNAPSHOT_FORMAT)
  expect(s.savedAt).toBe('2026-11-07T12:00:00.000Z')
  expect(s.vehicle?.type).toBe('QUADROTOR')
  expect(s.params[1]).toEqual({ id: 'BATT_CAPACITY', kind: 'int', type: 'INT32', value: 5200 })
  expect(isSnapshot(parseSnapshot(saveSnapshot(PARAMS, undefined)))).toBe(true)
})

it('refuses what is not a snapshot, saying why with a code', () => {
  expect(parseSnapshot('{')).toEqual({ code: 'notJson' })
  expect(parseSnapshot('{"format":"x"}')).toEqual({ code: 'notSnapshot' })
  expect(parseSnapshot(JSON.stringify({ ...saved(), version: 2 })))
    .toEqual({ code: 'snapshotVersion', version: '2', supported: 1 })
  expect(parseSnapshot(JSON.stringify({ ...saved(), params: [{ id: 1 }] }))).toEqual({ code: 'malformed' })
})

it('reviews a snapshot: what differs, what cannot be applied and why, and a different vehicle', () => {
  const s = saved()
  s.params = s.params.map(p => p.id === 'RTL_ALT' ? { ...p, value: 2000 } : p.id === 'FENCE_ENABLE' ? { ...p, value: 300 } : p)
  s.params.push({ id: 'NOT_A_PARAM', kind: 'int', type: 'INT32', value: 1 })
  s.params.push({ id: 'SYSID_THISMAV', kind: 'real', type: 'REAL32', value: 2 })
  s.vehicle = { ...VEHICLE, type: 'FIXED_WING' }
  const r = reviewSnapshot(s, PARAMS, { ...VEHICLE })

  expect(r.changes).toEqual([
    { id: 'FENCE_ENABLE', from: 0, to: 300, problem: { code: 'range', type: 'INT8', min: -128, max: 127 }, warning: null },
    { id: 'RTL_ALT', from: 1500, to: 2000, problem: null, warning: null },
    { id: 'NOT_A_PARAM', from: null, to: 1, problem: { code: 'notOnVehicle' }, warning: null },
    { id: 'SYSID_THISMAV', from: 1, to: 2, problem: { code: 'otherType', snapshot: 'REAL32', vehicle: 'INT16' }, warning: null },
  ])
  expect(r.unchanged).toBe(PARAMS.length - 2)
  expect(r.vehicleWarning)
    .toEqual({ was: 'FIXED_WING', wasAutopilot: 'ARDUPILOTMEGA', now: 'QUADROTOR', nowAutopilot: 'ARDUPILOTMEGA' })
  expect(r.source).toEqual({ kind: 'snapshot', savedAt: '2026-11-07T12:00:00.000Z' })
})

it('counts a float of -0 or a tiny negative in the file as the 0 the vehicle has: no change', () => {
  const trim = { id: 'TRIM_X', kind: 'real' as const, type: 'REAL32', value: 0 }
  const file = (value: number): Snapshot => ({ ...saved(), params: [{ id: 'TRIM_X', kind: 'real', type: 'REAL32', value }] })

  expect(reviewSnapshot(file(-0), [...PARAMS, trim], { ...VEHICLE }).changes).toEqual([])
  expect(reviewSnapshot(file(-1e-50), [...PARAMS, trim], { ...VEHICLE }).changes).toEqual([])
  expect(reviewSnapshot(file(0.5), [...PARAMS, { ...trim, value: -0 }], { ...VEHICLE }).changes).toHaveLength(1)
})

it('skips a read-only parameter and warns of a value outside the range, with metadata', () => {
  const s = saved()
  s.params = s.params.map(p => p.id === 'RTL_ALT' ? { ...p, value: 900000 } : p.id === 'BATT_CAPACITY' ? { ...p, value: 1 } : p)
  const metadata = new Map([['RTL_ALT', { min: 200, max: 300000, units: 'cm' }], ['BATT_CAPACITY', { readOnly: true }]])

  expect(reviewSnapshot(s, PARAMS, { ...VEHICLE }, { metadata }).changes).toEqual([
    { id: 'BATT_CAPACITY', from: 5200, to: 1, problem: { code: 'readOnly' }, warning: null },
    { id: 'RTL_ALT', from: 1500, to: 900000, problem: null, warning: { code: 'range', min: 200, max: 300000, units: 'cm' } },
  ])
})
