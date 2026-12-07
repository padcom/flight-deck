import { expect, it } from 'vitest'
import { withChips } from './chips'

it('names the AT7456E where the MAX7456 is chosen, and in what is searched', () => {
  const known = withChips(new Map([
    ['OSD_TYPE', { values: { 0: 'None', 1: 'MAX7456' }, longDescription: 'OSD type.' }],
    ['OSD_TYPE2', { values: { 0: 'None' } }],
    ['OSD_UNITS', { values: { 0: 'Metric' } }],
  ]))
  expect(known.get('OSD_TYPE')).toEqual({
    values: { 0: 'None', 1: 'MAX7456 / AT7456E' }, longDescription: 'OSD type. (MAX7456 / AT7456E)',
  })
  expect([known.get('OSD_TYPE2'), known.get('OSD_UNITS')]).toEqual([{ values: { 0: 'None' } }, { values: { 0: 'Metric' } }])
})
