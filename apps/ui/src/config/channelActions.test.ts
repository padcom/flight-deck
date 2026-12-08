// What the channels of the radio do.
import { expect, it } from 'vitest'
import { actionChannels, isTurned, sameActions, switchAt } from './channelActions'

it('has the channels the vehicle has an option of', () => {
  const has = new Set(['RC1_OPTION', 'RC7_OPTION', 'RC16_OPTION', 'RC17_OPTION'])
  expect(actionChannels(name => has.has(name))).toEqual([1, 7, 16])
})

it('says where a switch is as ArduPilot does, turned round when it is, and nothing without a pulse', () => {
  const at = (turned: boolean) => [0, 1000, 1199, 1200, 1500, 1800, 1801, 2000, 65_535].map(pulse => switchAt(pulse, turned))
  expect(at(false)).toEqual([null, 'low', 'low', 'middle', 'middle', 'middle', 'high', 'high', null])
  expect(at(true)).toEqual([null, 'high', 'high', 'middle', 'middle', 'middle', 'low', 'low', null])
  expect(switchAt(undefined, false)).toBeNull()
})

it('turns a switch round only when the channel is reversed and RC_OPTIONS heeds it', () => {
  const turned = (reversed: number, options: number) => {
    const values = new Map([['RC7_REVERSED', reversed], ['RC_OPTIONS', options]])

    return isTurned(7, name => values.get(name))
  }
  expect([turned(1, 128), turned(1, 32), turned(0, 128)]).toEqual([true, false, false])
})

it('finds the channels of the same action, and takes none for no action', () => {
  const all = [[5, 0], [6, 9], [7, 41], [8, 9], [9, 0]].map(([channel, action]) => ({ channel: channel!, action: action! }))
  expect(sameActions(all)).toEqual([[6, 8]])
  expect(sameActions(all.slice(0, 3))).toEqual([])
})
