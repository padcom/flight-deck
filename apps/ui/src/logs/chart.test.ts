// The graphs of a log as they are drawn.
import { expect, it } from 'vitest'
import { optionsOf, scalesOf, unitOf } from './chart'

const field = (name: string, unit: string) => ({ name, unit, text: false })
const LOG = {
  tables: [{ name: 'ATT', count: 1, fields: [field('Roll', 'deg'), field('Pitch', 'deg')] },
    { name: 'BAT[0]', count: 1, fields: [field('Volt', 'V')] }],
}
const of = (expression: string) => ({ expression, time: new Float64Array(), values: new Float64Array() })

it('knows the unit of a field, with or without its number', () => {
  expect(['ATT.Roll', 'BAT.Volt', 'BAT[0].Volt', 'ATT.Roll * 2'].map(one => unitOf(LOG, one))).toEqual(['deg', 'V', 'V', ''])
})

it('draws graphs of a unit on one scale, and has axes for two', () => {
  const graphs = ['ATT.Roll', 'ATT.Pitch', 'BAT.Volt', 'ATT.Roll * 2'].map(of)
  const scales = scalesOf(LOG, graphs)
  expect(scales).toEqual(['deg', 'deg', 'V', 'ATT.Roll * 2'])
  const options = optionsOf(scales, graphs, [0, 9])
  expect(options.axes?.map(axis => axis.scale)).toEqual([undefined, 'deg', 'V'])
  expect(options.series).toHaveLength(5)
  const chosen = scalesOf(LOG, graphs, new Map([['ATT.Roll', 'right'], ['ATT.Pitch', 'left']]))
  expect(chosen).toEqual(['right', 'left', 'V', 'ATT.Roll * 2'])
  expect(optionsOf(chosen, graphs, [0, 9]).axes?.map(axis => [axis.scale, axis.side])).toEqual([
    [undefined, undefined], ['left', 3], ['right', 1],
  ])
})
