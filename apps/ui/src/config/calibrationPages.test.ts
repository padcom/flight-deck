// The words of the accelerometer and compass calibration pages: the positions' marks, where the calibration is, a compass's
// report in words.
import type { AccelCalState, CompassCalCompass } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { accelWords, positionKey, positionMark } from './accelCal'
import { compassProgress, reportRow } from './compassCal'

it('marks the positions done, asked for now, or waiting, and says where the calibration is', () => {
  const state: AccelCalState = { phase: 'place', position: 3, done: [1, 2] }
  expect([1, 2, 3, 4].map(p => positionMark(state, p))).toEqual(['done', 'done', 'current', 'waiting'])
  expect([positionKey(4), positionKey(6), positionKey(null)]).toEqual(['noseDown', 'back', 'level'])
  expect(accelWords({ ...state, done: [] })).toEqual({ key: 'setup.accel.phase.place', where: 'setup.accel.position.right' })
})

it('writes a compass\'s report: the fitness, the offsets, an orientation it changes', () => {
  const report = {
    ok: true, status: 'SUCCESS', fitness: 12.345, offsets: [10.4, -20.6, 5], diagonals: [1, 1, 1], offDiagonals: [0, 0, 0],
    scaleFactor: 1, oldOrientation: 0, newOrientation: 0, autosaved: false,
  }
  const compass: CompassCalCompass = { id: 1, status: 'SUCCESS', pct: 100, report }
  expect(reportRow(compass))
    .toEqual({ number: 2, ok: true, status: 'SUCCESS', fitness: '12.3', offsets: '10, -21, 5', orientation: null })
  expect(reportRow({ ...compass, report: { ...report, newOrientation: 4 } })?.orientation).toBe('0 → 4')
  expect(reportRow({ ...compass, report: null })).toBeNull()
  expect([compassProgress({ ...compass, pct: 45 }), compassProgress({ ...compass, pct: 120 })]).toEqual([0.45, 1])
})
