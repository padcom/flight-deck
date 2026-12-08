// A page's PanelForm rows: the spec's range over the metadata, a check box as a choice of two, the words of its labels.
import { expect, it } from 'vitest'
import type { PageDescriptor } from './descriptor'
import { type RowSource, formRows, metaOf } from './rows'

const say = (key: string): string => `<${key}>`

it('puts the spec\'s range over the metadata\'s, and leaves the metadata alone where the spec says nothing', () => {
  const meta = { description: 'Radius', units: 'm', min: 30, max: 10_000, increment: 1 }
  const item = { kind: 'param', id: 'FENCE_RADIUS', control: 'c', range: { min: 30, max: 65_536 } } as const
  expect(metaOf(item, meta, say)).toEqual({ ...meta, max: 65_536 })
  expect(metaOf({ kind: 'param', id: 'X', control: 'c' }, meta, say)).toBe(meta)
  expect(metaOf({ kind: 'param', id: 'X', control: 'c' }, undefined, say)).toBeUndefined()
  expect(metaOf(item, undefined, say)).toEqual({ min: 30, max: 65_536 })
})

it('makes a check box a choice of its two values, named by the metadata where it names them', () => {
  const item = { kind: 'param', id: 'FENCE_ENABLE', control: 'c', values: { on: 1, off: 0 } } as const
  expect(metaOf(item, { values: { 1: 'Enabled' } }, say)?.values).toEqual({ 0: '<setup.off>', 1: 'Enabled' })
})

it('leaves what was a check box in Mission Planner a choice of all the values it has by now', () => {
  const item = { kind: 'param', id: 'FS_GCS_ENABLE', control: 'c', values: { on: 1, off: 0 } } as const
  const meta = { values: { 0: 'Disabled', 1: 'RTL', 2: 'Continue' } }
  expect(metaOf(item, meta, say)).toBe(meta)
})

it('makes the rows of a page: headings, parameters with their labels, facts, types and why a write was rejected', () => {
  const page: PageDescriptor = {
    screen: 'S',
    actions: [],
    items: [
      { kind: 'head', id: 'g', label: { key: 'config.S.g', text: 'Group' } },
      { kind: 'param', id: 'A', control: 'a', label: { key: 'config.S.l', text: 'A' }, values: { on: 1, off: 0 } },
      { kind: 'param', id: 'B', control: 'b' },
    ],
  }
  const facts = { vehicle: 1, draft: null, basis: undefined, write: 'idle' } as const
  const source: RowSource = {
    facts: () => facts, meta: () => undefined, typeOf: name => (name === 'A' ? 'INT8' : undefined),
    rejection: name => (name === 'B' ? 'no' : undefined), say, disabled: false,
  }
  expect(formRows(page, source)).toEqual([
    { kind: 'head', id: 'g', text: '<config.S.g>' },
    {
      kind: 'param', id: 'A', facts, disabled: false, label: '<config.S.l>', control: 'enum', type: 'INT8',
      meta: { values: { 0: '<setup.off>', 1: '<setup.on>' } },
    },
    { kind: 'param', id: 'B', facts, disabled: false, rejection: 'no' },
  ])
})
