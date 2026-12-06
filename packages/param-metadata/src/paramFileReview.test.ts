import { expect, it } from 'vitest'
import { diffValues } from './paramDiff'
import { parseParamFile } from './paramFile'
import { MALFORMED_LISTED, fileNotes, isReview, reviewFile, reviewText } from './paramFileReview'
import type { ListParam } from './paramList'
import { PARAMS, VEHICLE } from './paramList.testdata'
import { saveSnapshot } from './snapshot'

/** The mock vehicle's list with a REAL32 as the wire gives it. */
const VEHICLE_PARAMS: ListParam[] = [...PARAMS, { id: 'ATC_RAT_PIT_P', kind: 'real', type: 'REAL32', value: Math.fround(0.135) }]

it('lists what differs, reports the names the vehicle lacks, and counts what is the same already', () => {
  const file = parseParamFile('RTL_ALT,2000\r\nFENCE_ENABLE,0\r\nNOT_A_PARAM,1\r\nATC_RAT_PIT_P,0.135\r\n')

  const r = reviewFile(file, VEHICLE_PARAMS, { ...VEHICLE })

  expect(r.source).toEqual({ kind: 'file', format: 'param' })
  expect(r.changes).toEqual([
    { id: 'RTL_ALT', from: 1500, to: 2000, problem: null, warning: null },
    { id: 'NOT_A_PARAM', from: null, to: 1, problem: { code: 'notOnVehicle' }, warning: null },
  ])
  // 0.135 in the file is the float the vehicle holds for it: the same.
  expect(r.unchanged).toBe(2)
  expect(r.vehicleWarning).toBeNull()
  expect(r.notes).toEqual([])
})

it('does not apply a line of a QGroundControl file that is for another component, and says why', () => {
  const file = parseParamFile('1\t1\tRTL_ALT\t2000\t6\n1\t154\tFENCE_ENABLE\t1\t2\n')

  expect(reviewFile(file, PARAMS, { ...VEHICLE }).changes).toEqual([
    { id: 'RTL_ALT', from: 1500, to: 2000, problem: null, warning: null },
    { id: 'FENCE_ENABLE', from: 0, to: 1, problem: { code: 'otherComponent', file: 154, vehicle: 1 }, warning: null },
  ])
})

it('takes the value of a QGroundControl line whatever type it names: the vehicle\'s type is what it is checked against', () => {
  const file = parseParamFile('1\t1\tRTL_ALT\t2000\t9\n1\t1\tFENCE_ENABLE\t300\t6\n')

  expect(reviewFile(file, PARAMS, { ...VEHICLE }).changes.map(change => [change.id, change.problem?.code ?? null])).toEqual([
    ['RTL_ALT', null],
    ['FENCE_ENABLE', 'range'],
  ])
})

it('skips a read-only parameter, and FORMAT_VERSION always, and warns of a value outside the metadata\'s range', () => {
  const params: ListParam[] = [...PARAMS, { id: 'FORMAT_VERSION', kind: 'int', type: 'INT16', value: 120 }]
  const file = parseParamFile('FORMAT_VERSION 13\nBATT_CAPACITY 1\nRTL_ALT 900000\n')
  const metadata = new Map([['RTL_ALT', { min: 200, max: 300000, units: 'cm' }], ['BATT_CAPACITY', { readOnly: true }]])

  expect(reviewFile(file, params, { ...VEHICLE }, { metadata }).changes.map(change => change.problem ?? change.warning)).toEqual([
    { code: 'readOnly' },
    { code: 'readOnly' },
    { code: 'range', min: 200, max: 300000, units: 'cm' },
  ])
})

it('counts a read-only parameter that is the same already as unchanged, not as a row', () => {
  const metadata = new Map([['BATT_CAPACITY', { readOnly: true }]])
  const r = reviewFile(parseParamFile('BATT_CAPACITY 5200\n'), PARAMS, undefined, { metadata })

  expect([r.changes, r.unchanged]).toEqual([[], 1])
})

it('says which names are in the file twice, and which lines are not parameters, the first few by number', () => {
  const bad = Array.from({ length: MALFORMED_LISTED + 2 }, (_, index) => `junk ${index} here`)
  const notes = fileNotes(parseParamFile(['RTL_ALT,1', 'RTL_ALT,2', ...bad].join('\n')))

  expect(notes[0]).toEqual({ code: 'duplicate', id: 'RTL_ALT', lines: [1, 2] })
  expect(notes[1]).toEqual({ code: 'malformed', line: 3, text: 'junk 0 here' })
  expect(notes).toHaveLength(1 + MALFORMED_LISTED + 1)
  expect(notes.at(-1)).toEqual({ code: 'moreMalformed', count: 2 })
})

it('keeps the order of the wanted values, and treats a value as the number the vehicle holds', () => {
  const wanted = [{ id: 'WPNAV_SPEED', value: 800 }, { id: 'RTL_ALT', value: 1500.4 }, { id: 'ARMING_CHECK', value: 0 }]
  const d = diffValues(wanted, PARAMS)

  expect(d.changes.map(change => [change.id, change.to])).toEqual([['WPNAV_SPEED', 800], ['ARMING_CHECK', 0]])
  expect(d.unchanged).toBe(1)
})

it('says a value too large for a REAL32 is so, and a type that differs only when the source says one', () => {
  expect(diffValues([{ id: 'WPNAV_SPEED', value: 1e40 }], PARAMS).changes[0]?.problem).toEqual({ code: 'tooLarge' })
  expect(diffValues([{ id: 'RTL_ALT', value: 2, kind: 'real', type: 'REAL32' }], PARAMS).changes[0]?.problem)
    .toEqual({ code: 'otherType', snapshot: 'REAL32', vehicle: 'INT32' })
  expect(diffValues([{ id: 'RTL_ALT', value: 2 }], PARAMS).changes[0]?.problem).toBeNull()
})

it('reviews a text whichever it is: a parameter file, a snapshot, or neither', () => {
  const file = reviewText('RTL_ALT 2000\n', { params: PARAMS, vehicle: { ...VEHICLE } })
  const snapshot = reviewText(saveSnapshot(PARAMS.map(p => ({ ...p, value: p.value + 1 })), undefined), { params: PARAMS })

  expect(isReview(file) && file.changes.map(change => change.id)).toEqual(['RTL_ALT'])
  expect(isReview(snapshot) && snapshot.source.kind).toBe('snapshot')
  expect(reviewText('nothing here', { params: PARAMS })).toEqual({ code: 'noParamLines' })
  expect(reviewText('{', { params: PARAMS })).toEqual({ code: 'notJson' })
})

it('leaves out the vehicle\'s own bookkeeping: counters, totals, the last log, and what the metadata calls volatile', () => {
  const params: ListParam[] = [
    { id: 'STAT_RUNTIME', kind: 'int', type: 'UINT32', value: 400 },
    { id: 'STAT_BOOTCNT', kind: 'int', type: 'UINT16', value: 12 },
    { id: 'LOG_LASTFILE', kind: 'int', type: 'INT16', value: 3 },
    { id: 'BATT_TOTAL', kind: 'real', type: 'REAL32', value: 1 },
    { id: 'AHRS_EKF_TYPE', kind: 'int', type: 'INT8', value: 3 },
    { id: 'RTL_ALT', kind: 'int', type: 'INT32', value: 1500 },
  ]
  const wanted = [
    { id: 'STAT_RUNTIME', value: 0 },
    { id: 'STAT_BOOTCNT', value: 1 },
    { id: 'LOG_LASTFILE', value: 9 },
    { id: 'BATT_TOTAL', value: 2 },
    { id: 'AHRS_EKF_TYPE', value: 2 },
    { id: 'RTL_ALT', value: 2000 },
  ]
  const metadata = new Map([['AHRS_EKF_TYPE', { volatile: true }]])
  const diff = diffValues(wanted, params, { metadata })

  expect(diff.changes.map(change => change.id)).toEqual(['RTL_ALT'])
  expect(diff).toMatchObject({ unchanged: 0, bookkeeping: 5 })
})
