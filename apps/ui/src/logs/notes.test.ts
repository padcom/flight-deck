// The ready-made graphs, and what a log's errors and events mean.
import { expect, it } from 'vitest'
import en from '../i18n/locales/en.json'
import { type Words, marksOf, noteText } from './notes'
import { readyFor } from './ready'

/**
 * An English message.
 *
 * @param key its key
 * @returns it
 */
const at = (key: string): unknown => key.split('.').reduce<unknown>((o, k) => Object(o)[k], en)
const WORDS: Words = {
  te: key => at(key) !== undefined,
  t: (key, values = {}) => String(at(key)).replaceAll(/\{\w+\}/gu, name => String(values[name.slice(1, -1)])),
}

it('says what errors and events mean', () => {
  const said = (subsystem: number | null, code: number) => noteText(WORDS, { time: 0, subsystem, code })
  expect(said(null, 11)).toBe('Disarmed')
  expect(said(null, 250)).toBe('Event 250')
  expect(said(12, 1)).toBe('Crash check: crash')
  expect(said(6, 0)).toBe('Battery failsafe: resolved')
  expect(said(9, 5)).toBe('Fence: breached: maximum altitude, polygon')
  expect(said(10, 16)).toBe('Flight mode: mode 16 could not be entered')
  expect(said(99, 77)).toBe('Subsystem 99: code 77')
})

it('marks modes, errors and messages in order', () => {
  const marks = marksOf(WORDS, {
    modes: [{ time: 5, text: 'RTL' }], notes: [{ time: 2, subsystem: 16, code: 2 }], texts: [{ time: 3, text: 'hello' }],
  })
  expect(marks.map(mark => mark.kind)).toEqual(['errors', 'messages', 'modes'])
})

it('offers the graphs a log has the fields for', () => {
  const field = (name: string) => ({ name, unit: '', text: false })
  const tables = [{ name: 'ATT', count: 1, fields: ['Roll', 'Pitch'].map(field) }]
  expect(readyFor(tables)).toContainEqual({ name: 'Attitude/Roll and Pitch', expressions: ['ATT.Roll', 'ATT.Pitch'] })
  expect(readyFor([])).toEqual([])
  const imu = [{ name: 'IMU[0]', count: 1, fields: ['AccX', 'AccY', 'AccZ'].map(field) }]
  expect(readyFor(imu).length).toBeGreaterThan(0)
})
