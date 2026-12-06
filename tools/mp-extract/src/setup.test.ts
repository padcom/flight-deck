import { expect, it } from 'vitest'
import { setupCalls } from './setup.ts'

const TYPES: Readonly<Record<string, string>> = {
  num: 'MavlinkNumericUpDown', check: 'MavlinkCheckBox', combo: 'MavlinkComboBox', range: 'RangeControl',
}

/**
 * The setup calls of some code-behind, with the controls above.
 *
 * @param source the code
 * @returns the calls and the unknown receivers
 */
function calls(source: string): ReturnType<typeof setupCalls> {
  return setupCalls(source, name => TYPES[name])
}

it('reads a numeric control\'s parameter and its literal range', () => {
  const { calls: found } = calls(`num.setup(-100, 1000.5f, (float)CurrentState.fromDistDisplayUnit(1), 0.01f, "FENCE_ALT_MAX",
    MainV2.comPort.MAV.param);`)

  expect(found).toEqual([{
    control: 'num',
    line: 1,
    args: [
      '-100', '1000.5f', '(float)CurrentState.fromDistDisplayUnit(1)', '0.01f', '"FENCE_ALT_MAX"', 'MainV2.comPort.MAV.param',
    ],
    params: ['FENCE_ALT_MAX'],
    range: { min: -100, max: 1000.5, increment: 0.01 },
  }])
})

it('reads every name of a parameter with alternatives, and a check box\'s values', () => {
  const { calls: found } = calls(`
    this.num.setup(0, 0, 1, 0.001f, new[] {"HLD_LAT_P", "POS_XY_P"}, MainV2.comPort.MAV.param);
    check.setup(1, 0, "FENCE_ENABLE", MainV2.comPort.MAV.param, null, () => { if (check.Checked) Go("x"); });`)

  expect(found.map(call => [call.control, call.params, call.range, call.values])).toEqual([
    ['num', ['HLD_LAT_P', 'POS_XY_P'], { min: 0, max: 0, increment: 0.001, scale: 1 }, undefined],
    ['check', ['FENCE_ENABLE'], undefined, { on: 1, off: 0 }],
  ])
})

it('records each alternative setup of a control', () => {
  const { calls: found } = calls(`
    if (MainV2.comPort.MAV.param.ContainsKey("RTL_ALT_M"))
        num.setup(1, 500, 1, 1, "RTL_ALT_M", MainV2.comPort.MAV.param);
    else
        num.setup(1, 500, 100, 1, "RTL_ALT", MainV2.comPort.MAV.param);`)

  expect(found.map(call => [call.line, call.params])).toEqual([[3, ['RTL_ALT_M']], [5, ['RTL_ALT']]])
})

it('reads a combo box\'s parameter once, and a RangeControl\'s range', () => {
  const { calls: found } = calls(`
    combo.setup(ParameterMetaDataRepository.GetParameterOptionsInt("FENCE_TYPE", fw), "FENCE_TYPE", MainV2.comPort.MAV.param);
    range.setup("ACRO_P", "Description", "Label", 0.5f, 1, 1, 10, "");`)

  expect(found.map(call => [call.params, call.range])).toEqual([
    [['FENCE_TYPE'], undefined],
    [['ACRO_P'], { min: 1, max: 10, increment: 0.5, scale: 1 }],
  ])
})

it('reports setup calls on things that aren\'t designer controls, and ignores the class\'s own setup', () => {
  const result = calls(`
    foreach (var ctl in list) ctl.setup(0, 0, 1, 1, "X", p);
    setup(1);
    other.thing.setup(2);`)

  expect(result.calls).toEqual([])
  expect(result.unknown).toEqual([{ name: 'ctl', line: 2 }])
})
