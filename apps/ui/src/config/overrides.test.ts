// The spec overrides (specs/overrides): how a patch applies, and the two screens they fix.
import { expect, it } from 'vitest'
import failsafe from '../../../../specs/config/ConfigFailSafe.json'
import { type ScreenSpec, describePage, paramsOf } from './descriptor'
import { unknownControls, withOverrides } from './overrides'
import { OVERRIDDEN, SPECS, specOf } from './specs'

/** A screen with a group, a Label after its field, a field set up with a range, and a button. */
const SPEC: ScreenSpec = {
  name: 'S',
  title: null,
  controls: [
    {
      name: 'box', type: 'GroupBox', text: 'Box', children: [
        {
          name: 'f', type: 'MavlinkNumericUpDown', params: ['A'],
          setup: [{ args: ['1', '9', '1', '1'], params: ['A'], range: { min: 1, max: 9, scale: 1 } }],
        },
        { name: 'l', type: 'Label', text: 'After' },
      ],
    },
    { name: 'g', type: 'MavlinkComboBox', params: ['B'] },
    { name: 'go', type: 'MyButton', text: 'Go', events: { click: 'go' } },
  ],
}

it('labels a field from another control or with its own words, and renames a group and a button', () => {
  const spec = withOverrides(SPEC, {
    screen: 'S', controls: {
      f: { labelFrom: 'l' }, g: { label: 'Gee' }, box: { label: 'Boxed' }, go: { label: 'Went' },
    },
  })
  const page = describePage(spec, () => true)
  expect(page.items.map(item => `${item.id} ${item.label?.key} ${item.label?.text}`))
    .toEqual(['box config.S.box Boxed', 'A config.S.l After', 'B config.S.g Gee'])
  expect(page.actions.map(action => action.label.text)).toEqual(['Went'])
})

it('replaces parameters and ranges (the setup calls then no longer apply), and hides a control', () => {
  const controls = { f: { params: ['C'], range: { min: 2, max: 4, scale: 10 } }, g: { hidden: true as const } }
  const spec = withOverrides(SPEC, { screen: 'S', controls })
  expect(paramsOf(describePage(spec, () => true)))
    .toEqual([{ kind: 'param', id: 'C', control: 'f', range: { min: 20, max: 40 }, numeric: true }])
})

it('refuses overrides that name a control the spec does not have', () => {
  const overrides = { screen: 'S', controls: { nope: { label: 'x' }, f: { labelFrom: 'gone' } } }
  expect(unknownControls(SPEC, overrides)).toEqual(['nope', 'gone'])
  expect(() => withOverrides(SPEC, overrides)).toThrow('nope, gone')
  expect(withOverrides(SPEC, undefined)).toBe(SPEC)
})

it('applies every overrides file to its spec, and labels every field of the failsafe and ESC calibration pages', () => {
  expect(OVERRIDDEN).toEqual(expect.arrayContaining(['ConfigFailSafe', 'ConfigESCCalibration']))
  expect(SPECS.find(spec => spec.name === 'ConfigFailSafe')).not.toEqual(failsafe)

  for (const screen of ['ConfigFailSafe', 'ConfigESCCalibration']) {
    const unlabelled = paramsOf(describePage(specOf(screen)!, () => true)).filter(item => item.label === undefined)
    expect(unlabelled).toEqual([])
  }
})
