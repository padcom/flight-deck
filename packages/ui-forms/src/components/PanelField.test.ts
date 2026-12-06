// A field bound to one parameter, from its facts and its metadata: the control, the unit, the range and the names come from the
// metadata unless the caller gives them, and a parameter the vehicle sets itself cannot be changed.
import { EnumField } from '@flight-deck/design'
import type { FieldFacts, ParamMeta } from '@flight-deck/param-metadata'
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { withI18n } from '../testing/testing'
import BitField from './BitField.vue'
import NumberField from './NumberField.vue'
import PanelField from './PanelField.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/**
 * A field for a parameter the vehicle holds a value of, with no draft.
 *
 * @param value the vehicle's value
 * @param more what else to give it
 * @returns the wrapper
 */
function field(value: number, more: Record<string, unknown> = {}): VueWrapper {
  const facts: FieldFacts = { vehicle: value, draft: null, basis: undefined, write: 'idle' }
  mounted = mount(PanelField, { ...withI18n, props: { id: 'RTL_ALT', facts, ...more }, attachTo: document.body })

  return mounted
}

const RTL: ParamMeta = { description: 'Return altitude', units: 'cm', min: 200, max: 3000, increment: 100 }

it('is a number in the unit a person reads, with the metadata\'s range and step, and drafts in the stored unit', async () => {
  const wrapper = field(1500, { meta: RTL, type: 'INT16' })
  const input = wrapper.get('input')

  expect((input.element as HTMLInputElement).value).toBe('15')
  expect(wrapper.getComponent(NumberField).props()).toMatchObject({ unit: 'cm', min: 200, max: 3000, step: 100, integer: true })
  await input.trigger('keydown', { key: 'ArrowUp' })

  expect(wrapper.emitted('draft')).toEqual([[1600]])
  expect(wrapper.get('[data-param]').attributes('data-param')).toBe('RTL_ALT')
})

it('takes what the caller gives over the metadata', () => {
  const wrapper = field(1500, { meta: RTL, unit: 'm', max: 9000, label: 'Height' })

  expect(wrapper.getComponent(NumberField).props()).toMatchObject({ unit: 'm', max: 9000, label: 'Height' })
})

it('is a choice from the named values, lowest first, and the bits of a bitmask when bits are named', () => {
  const values = field(1, { meta: { values: { 2: 'Hexa', 1: 'Quad' } } })

  expect(values.getComponent(EnumField).props('options')).toEqual([{ value: 1, label: 'Quad' }, { value: 2, label: 'Hexa' }])
  const bits = field(3, { meta: { bits: { 0: 'All', 1: 'Barometer' } }, type: 'UINT8' })

  expect(bits.getComponent(BitField).props('options')).toEqual([{ bit: 0, name: 'All' }, { bit: 1, name: 'Barometer' }])
})

it('is a plain number without metadata, and off for a parameter the vehicle sets itself or when the caller says so', () => {
  expect(field(7).getComponent(NumberField).props()).toMatchObject({ unit: undefined, min: undefined, integer: false })
  expect(field(7, { meta: { readOnly: true } }).get('input').attributes('disabled')).toBeDefined()
  expect(field(7, { disabled: true }).get('input').attributes('disabled')).toBeDefined()
  expect(field(7).get('input').attributes('disabled')).toBeUndefined()
})

it('passes on the person\'s answer to a conflict', async () => {
  const facts: FieldFacts = { vehicle: 1600, draft: 1800, basis: 1500, write: 'idle' }
  mounted = mount(PanelField, { ...withI18n, props: { id: 'RTL_ALT', facts, meta: RTL }, attachTo: document.body })
  const [keep, take] = mounted.findAll('.conflict-box button')

  await keep?.trigger('click')
  await take?.trigger('click')

  expect([mounted.emitted('keep'), mounted.emitted('take')]).toEqual([[[]], [[]]])
})
