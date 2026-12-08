import type { ParamMeta } from '@flight-deck/param-metadata'
import { expect, it } from 'vitest'
import {
  bandOf, channelPulse, channelValues, choiceName, flightModeParams, hasBit, modeChoices, simpleApplies, switchPosition, withBit,
} from './flightModes'

it('takes FLTMODE1..6 on Copter and Plane, MODE1..6 on Rover, with the channel each has', () => {
  const copter = new Set(['FLTMODE1', 'FLTMODE_CH', 'SIMPLE', 'SUPER_SIMPLE'])
  expect(flightModeParams(name => copter.has(name))).toEqual({
    modes: ['FLTMODE1', 'FLTMODE2', 'FLTMODE3', 'FLTMODE4', 'FLTMODE5', 'FLTMODE6'], channel: 'FLTMODE_CH', simple: true,
  })
  const rover = new Set(['MODE1', 'MODE_CH'])
  expect(flightModeParams(name => rover.has(name))).toMatchObject({ channel: 'MODE_CH', simple: false })
  expect(flightModeParams(name => rover.has(name)).modes[5]).toBe('MODE6')
  expect(flightModeParams(() => false)).toMatchObject({ channel: undefined, simple: false })
})

it('selects the row by MP\'s pulse bands, and labels them', () => {
  const pulses = [0, 1230, 1231, 1360, 1361, 1490, 1491, 1620, 1621, 1749, 1749.9, 1750, 2000]
  expect(pulses.map(p => switchPosition(p)).join('')).toBe('0011223344455')
  expect(bandOf(0)).toEqual({ from: 0, to: 1230 })
  expect(bandOf(2)).toEqual({ from: 1361, to: 1490 })
  expect(bandOf(5)).toEqual({ from: 1750, to: null })
})

it('reads a channel\'s pulse, 0 when there is none', () => {
  expect(channelPulse([1500, 1100, 1000, 1500, 1800], 5)).toBe(1800)
  expect(channelPulse([1500], 5)).toBe(0)
  expect(channelPulse(undefined, 5)).toBe(0)
  expect(channelPulse([1500], undefined)).toBe(0)
})

it('sets and clears a row\'s bit of SIMPLE', () => {
  expect(hasBit(5, 2)).toBe(true)
  expect(hasBit(5, 1)).toBe(false)
  expect(hasBit(undefined, 0)).toBe(false)
  expect(withBit(5, 1, true)).toBe(7)
  expect(withBit(5, 2, false)).toBe(1)
  expect(withBit(5, 0, true)).toBe(5)
  expect(withBit(undefined, 5, true)).toBe(32)
})

it('allows Simple in the modes MP lists, ours spelt with underscores', () => {
  expect(['ALT_HOLD', 'LOITER', 'SMART_RTL', 'Stabilize', 'ZIGZAG'].every(m => simpleApplies(m))).toBe(true)
  expect(['ACRO', 'GUIDED', 'DRIFT', 'FLIP'].some(m => simpleApplies(m))).toBe(false)
})

it('names the modes from the description, else from the vehicle\'s table', () => {
  expect(modeChoices({ values: { 0: 'Stabilize', 5: 'Loiter' } }, 2)).toEqual([
    { value: 0, label: 'Stabilize' }, { value: 5, label: 'Loiter' },
  ])
  const copter = modeChoices(undefined, null)
  expect(choiceName(copter, 16)).toBe('POSHOLD')
  expect(choiceName(modeChoices(undefined, 10), 4)).toBe('HOLD')
  expect(choiceName(copter, 99)).toBe('99')
  expect(choiceName(copter, undefined)).toBe('')
})

it('offers the channels the parameter names, else none and all 16, and always the one it is on', () => {
  expect(channelValues(undefined, undefined)).toEqual(Array.from({ length: 17 }, (_, i) => i))
  const meta = { values: { 0: 'Disabled', 5: 'Channel5', 10: 'Channel10', 8: 'Channel8' } } as unknown as ParamMeta
  expect(channelValues(meta, 8)).toEqual([0, 5, 8, 10])
  expect(channelValues(meta, 3)).toEqual([0, 3, 5, 8, 10])
})
