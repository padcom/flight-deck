// How well the vehicle's sensors do.
import type { HeardMessage } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { EKF, VIBRATION, barsOf, flagsOf } from './sensors'

it('draws the fields that tell how well the sensors do', () => {
  const fields: HeardMessage['fields'] = [
    ['time_usec', '5', 'us'], ['vibration_x', '10', ''], ['vibration_y', '45', ''], ['vibration_z', '120', ''],
  ]
  const messages = [{ system: 1, component: 1, id: 241, name: 'VIBRATION', sent: false, count: 1, hz: 1, bytes: 1, fields }]
  expect(barsOf(messages, VIBRATION)).toEqual([
    { name: 'vibration_x', value: 10, part: 10 / 90, standing: 'good' },
    { name: 'vibration_y', value: 45, part: 0.5, standing: 'doubtful' },
    { name: 'vibration_z', value: 120, part: 1, standing: 'bad' },
  ])
  expect(barsOf(messages, EKF)).toEqual([])
})

it('reads the flags of the position estimate', () => {
  const fields: HeardMessage['fields'] = [['flags', String(1 + 128), '']]
  const flags = flagsOf([{ system: 1, component: 1, id: 193, name: EKF.message, sent: false, count: 1, hz: 1, bytes: 1, fields }])
  expect(flags.filter(({ on }) => on)).toEqual([
    { id: 'attitude', on: true, bad: false }, { id: 'constant', on: true, bad: true },
  ])
  expect(flagsOf([])).toEqual([])
})
