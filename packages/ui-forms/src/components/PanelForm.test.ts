import { expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import PanelForm from './PanelForm.vue'
import type { FormRow } from '../lib/panelForm'
import { withI18n } from '../testing/testing'

const ROWS: FormRow[] = [
  { kind: 'head', id: 'h', text: 'Failsafe' },
  { kind: 'note', id: 'n', text: 'Used when the link is lost.' },
  { kind: 'warn', id: 'w', text: 'Test with the propellers off.' },
  { kind: 'info', id: 'i', label: 'Firmware', value: '4.5.7' },
  { kind: 'slider', id: 's', label: 'Return altitude', value: 20, min: 5, max: 100, step: 1, text: '20 m' },
  { kind: 'check', id: 'c', label: 'Return on low battery', value: true },
  { kind: 'text', id: 't', label: 'Name', value: 'Quad 1', placeholder: 'A name' },
  {
    kind: 'enum',
    id: 'e',
    label: 'Failsafe action',
    value: 1,
    options: [{ value: 0, label: 'Report only' }, { value: 1, label: 'Land' }],
  },
  { kind: 'button', id: 'b', label: 'Save', tone: 'primary' },
]

/**
 * The form with its rows.
 *
 * @param rows what to show
 * @returns the wrapper
 */
const form = (rows: FormRow[] = ROWS) => mount(PanelForm, { ...withI18n, props: { rows } })

it('has a heading, a note, a warning that is read out as an alert, and a value that cannot be changed', () => {
  const wrapper = form()

  expect(wrapper.get('h3').text()).toBe('Failsafe')
  expect(wrapper.get('.form-note').text()).toBe('Used when the link is lost.')
  expect(wrapper.get('.form-warn').attributes('role')).toBe('alert')
  expect(wrapper.get('.form-info').text()).toContain('Firmware')
  expect(wrapper.get('.form-info .value').text()).toBe('4.5.7')
})

it('the rows of a form: has a slider with its value in words, a tick, a text field in the mono face and an enum field', () => {
  const wrapper = form()

  expect(wrapper.get('.form-slider .value').text()).toBe('20 m')
  expect((wrapper.get('.form-slider input').element as HTMLInputElement).value).toBe('20')
  expect(wrapper.get('.kit-check').text()).toBe('Return on low battery')
  expect(wrapper.get('.kit-input.mono').attributes('placeholder')).toBe('A name')
  const combobox = wrapper.get('[role="combobox"]')

  expect(wrapper.get(`label[for="${combobox.attributes('id')}"]`).text()).toBe('Failsafe action')
})

it('the rows of a form: has a button, drawn as it is asked to be', () => {
  expect(form().get('button.form-button').classes()).toContain('primary')
})

it('the rows of a form: has nothing for no rows', () => {
  expect(form([]).get('.panel-form').element.children).toHaveLength(0)
})

it('two forms on a page: give their fields ids of their own, though their rows have the same ids', () => {
  const both = { render: () => [h(PanelForm, { rows: ROWS }), h(PanelForm, { rows: ROWS })] }
  const page = mount(both, { ...withI18n, attachTo: document.body })
  const ids = page.findAll('[role="combobox"]').map(field => field.attributes('id'))

  expect(ids).toHaveLength(2)
  expect(ids[0]).not.toBe(ids[1])
  page.unmount()
})

it('what the user does: is said with the id of the row and the new value', async () => {
  const wrapper = form()

  await wrapper.get('.form-slider input').setValue('35')
  await wrapper.get('.kit-check input').setValue(false)
  await wrapper.get('.kit-input.mono').setValue('Quad 2')
  await wrapper.get('button.form-button').trigger('click')

  expect(wrapper.emitted('change')).toEqual([['s', 35], ['c', false], ['t', 'Quad 2']])
  expect(wrapper.emitted('press')).toEqual([['b']])
})

it('what the user does: includes an enum field picking a value', async () => {
  const wrapper = form()
  await wrapper.get('[role="combobox"]').trigger('focus')

  await wrapper.findAll('[role="option"]')[0]?.trigger('click')

  expect(wrapper.emitted('change')).toEqual([['e', 0]])
})

it('what the user does: does not change the rows itself: the caller owns the values', async () => {
  const wrapper = form()

  await wrapper.get('.kit-check input').setValue(false)

  expect(ROWS.find(row => row.id === 'c')).toMatchObject({ value: true })
  expect(wrapper.emitted('change')).toEqual([['c', false]])
})

/** A form of parameters: a number with its metadata, and one the vehicle sets itself. */
const PARAMS: FormRow[] = [
  {
    kind: 'param',
    id: 'RTL_ALT',
    facts: { vehicle: 1500, draft: null, basis: undefined, write: 'idle' },
    meta: { description: 'Return altitude', units: 'cm', min: 200, max: 3000 },
    type: 'INT32',
  },
  {
    kind: 'param',
    id: 'STAT_RUNTIME',
    facts: { vehicle: 42, draft: null, basis: undefined, write: 'idle' },
    meta: { readOnly: true },
  },
  {
    kind: 'param',
    id: 'FENCE_RADIUS',
    label: 'Fence radius',
    facts: { vehicle: 100, draft: 150, basis: 90, write: 'idle' },
  },
]

it('a parameter row: is labelled with its description and its name, and is a field bound to the parameter', () => {
  const wrapper = form(PARAMS)
  const input = wrapper.get('[data-param="RTL_ALT"] input')
  const label = wrapper.get(`label[for="${input.attributes('id')}"]`)

  expect(label.text()).toBe('Return altitude RTL_ALT')
  expect((input.element as HTMLInputElement).value).toBe('15')
  expect(wrapper.get('[data-param="STAT_RUNTIME"] input').attributes('disabled')).toBeDefined()
  expect(wrapper.findAll('label')[1]?.text()).toBe('STAT_RUNTIME')
})

it('a parameter row: says a draft as a change of the row, and the answer to a conflict with the row\'s id', async () => {
  const wrapper = form(PARAMS)

  await wrapper.get('[data-param="RTL_ALT"] input').setValue('20')
  await wrapper.get('[data-param="RTL_ALT"] input').trigger('keydown', { key: 'Enter' })
  const [keep, take] = wrapper.findAll('[data-param="FENCE_RADIUS"] .conflict-box button')
  await keep?.trigger('click')
  await take?.trigger('click')

  expect(wrapper.emitted('change')).toEqual([['RTL_ALT', 2000]])
  expect([wrapper.emitted('keep'), wrapper.emitted('take')]).toEqual([[['FENCE_RADIUS']], [['FENCE_RADIUS']]])
})
