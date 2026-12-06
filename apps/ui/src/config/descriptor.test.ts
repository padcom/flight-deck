// The page descriptors of the real specs: the fence (a table of labels and fields) and Copter's extended tuning (group boxes).
import { expect, it } from 'vitest'
import fence from '../../../../specs/config/ConfigAC_Fence.json'
import copter from '../../../../specs/config/ConfigArducopter.json'
import { type ScreenSpec, describePage, messagesOf, paramsOf, scaleOf, storedRange } from './descriptor'

/**
 * A vehicle that has these parameters.
 *
 * @param names the parameters
 * @returns whether it has one
 */
function having(...names: string[]): (name: string) => boolean {
  const set = new Set(names)

  return name => set.has(name)
}

it('makes the fence page: labels from the table\'s rows, the spec\'s ranges, the check box\'s values, an older RTL_ALT', () => {
  const page = describePage(fence as ScreenSpec, having('FENCE_ENABLE', 'FENCE_TYPE', 'FENCE_RADIUS', 'FENCE_ALT_MAX', 'RTL_ALT'))
  expect(page.items).toEqual([
    {
      kind: 'param', id: 'FENCE_ENABLE', control: 'mavlinkCheckBox1', values: { on: 1, off: 0 },
      label: { key: 'config.ConfigAC_Fence.label3enable', text: 'Enable' },
    },
    {
      kind: 'param', id: 'FENCE_TYPE', control: 'mavlinkComboBox1',
      label: { key: 'config.ConfigAC_Fence.label4type', text: 'Type' },
    },
    {
      kind: 'param', id: 'FENCE_ALT_MAX', control: 'mavlinkNumericUpDown1', range: { min: 10, max: 1000, increment: 1 },
      numeric: true,
      label: { key: 'config.ConfigAC_Fence.label6maxalt', text: 'Max Alt' },
    },
    {
      kind: 'param', id: 'FENCE_RADIUS', control: 'mavlinkNumericUpDown2', range: { min: 30, max: 65_536, increment: 1 },
      numeric: true,
      label: { key: 'config.ConfigAC_Fence.label7maxrad', text: 'Max Radius' },
    },
    {
      // RTL_ALT is in centimetres: the shown range (metres) times the call's scale, fromDistDisplayUnit(100).
      kind: 'param', id: 'RTL_ALT', control: 'mavlinkNumericUpDown3', range: { min: 100, max: 50_000, increment: 100 },
      numeric: true,
      label: { key: 'config.ConfigAC_Fence.label2rtlalt', text: 'RTL Altitude' },
    },
  ])
  expect(page.actions).toEqual([])
})

it('takes the newer name where the vehicle has it (RTL_ALT_M), with its own call\'s range', () => {
  const page = describePage(fence as ScreenSpec, having('RTL_ALT_M', 'RTL_ALT'))
  expect(paramsOf(page)).toMatchObject([{ id: 'RTL_ALT_M', range: { min: 1, max: 500, increment: 1 } }])
})

it('makes sections of the group boxes, labels from the Labels before the fields, and lists the buttons as actions', () => {
  const page = describePage(copter as ScreenSpec, having(
    'ATC_ANG_RLL_P', 'ATC_RAT_RLL_P', 'ATC_RAT_RLL_I', 'ATC_RAT_RLL_FLTD', 'ATC_RAT_PIT_FLTD', 'TUNE', 'INS_NOTCH_ENABLE',
  ))
  const shown = page.items.map(item => `${item.kind} ${item.id} ${item.label?.text ?? '-'}`)
  expect(shown).toEqual([
    'head groupBox22 Stabilize Roll (Error to Rate)',
    'param ATC_ANG_RLL_P P',
    'head groupBox25 Rate Roll',
    'param ATC_RAT_RLL_P P',
    'param ATC_RAT_RLL_I I',
    // Two Labels, then their two fields: the first field takes the first Label.
    'param ATC_RAT_RLL_FLTD FLTD',
    'head groupBox24 Rate Pitch',
    // Its Labels come after the fields: none, and the metadata's description says it.
    'param ATC_RAT_PIT_FLTD -',
    'param TUNE Tune',
    'head groupBox8 Static Notch Filter',
    'param INS_NOTCH_ENABLE -',
  ])
  expect(page.actions.map(a => a.label.text)).toEqual(['Write Params', 'Refresh Screen'])
})

it('leaves out a section without a parameter of the vehicle, and a page without any', () => {
  const page = describePage(copter as ScreenSpec, having('TUNE'))
  expect(page.items.map(item => item.id)).toEqual(['TUNE'])
  expect(paramsOf(describePage(copter as ScreenSpec, having('NOPE')))).toEqual([])
})

it('reads a range\'s scale from the call, or from the display unit it is written with, and says none it cannot know', () => {
  expect(scaleOf({ args: ['0', '0', '100', '1'], params: [], range: { scale: 100 } })).toBe(100)
  expect(scaleOf({ args: ['1', '500', '(float)CurrentState.fromDistDisplayUnit(100)'], params: [] })).toBe(100)
  expect(scaleOf({ args: ['1', '500', 'scale'], params: [] })).toBeUndefined()
  expect(storedRange({ min: 0, max: 0, increment: 0, scale: 1 }, 1)).toBeUndefined()
  expect(storedRange({ min: 0, max: 0, increment: 0.5 }, 2)).toEqual({ increment: 1 })
})

it('gives the words of a page by key, and none for a spec that is no parameter page', () => {
  expect(messagesOf(fence as ScreenSpec)).toMatchObject({ 'config.ConfigAC_Fence.label7maxrad': 'Max Radius' })
  expect(messagesOf({ name: 'X', title: null, controls: [{ name: 'b', type: 'MyButton', text: 'Go', events: { click: 'go' } }] }))
    .toEqual({})
})
