// The comparison with a file or with the defaults: the rows, the filters, the ticks, and why a file cannot be compared.
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { METADATA, PARAMS } from '../../testing/params'
import { withI18n } from '../../testing/testing'
import ParamCompare from './ParamCompare.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/**
 * The comparison of the test vehicle with a file's text.
 *
 * @param text the text
 * @returns the wrapper
 */
async function comparedWith(text: string): Promise<VueWrapper> {
  mounted = mount(ParamCompare, {
    ...withI18n,
    props: { other: { kind: 'file', text }, params: PARAMS, metadata: METADATA },
    attachTo: document.body,
  })
  await flushPromises()

  return mounted
}

/**
 * The texts of a row's cells.
 *
 * @param wrapper the comparison
 * @param id the row's parameter
 * @returns the texts
 */
const cells = (wrapper: VueWrapper, id: string) => wrapper.findAll(`[data-id="${id}"] .compare-td`).map(cell => cell.text())

/**
 * The parameters of the rows shown.
 *
 * @param wrapper the comparison
 * @returns their names
 */
const shownIds = (wrapper: VueWrapper) => wrapper.findAll('[data-id]').map(row => row.attributes('data-id'))

it('shows only the differences at first, with the values\' names and units, and how many of each kind', async () => {
  const wrapper = await comparedWith('RTL_ALT,2000\nFENCE_ENABLE,1\nARMING_CHECK,1\nNOT_A_PARAM,1\n')

  expect(wrapper.get('h3').text()).toBe('Compared with: Parameter file: ArduPilot .param (NAME,VALUE)')
  expect(wrapper.get('.compare-summary').text())
    .toBe(`Different: 2; only on the vehicle: ${PARAMS.length - 3}; not on the vehicle: 1; the same: 1.`)
  expect(cells(wrapper, 'RTL_ALT')).toEqual(['', 'RTL_ALT', '1500 cm', '2000 cm', 'Different'])
  expect(cells(wrapper, 'FENCE_ENABLE')).toEqual(['', 'FENCE_ENABLE', 'Disabled (0)', 'Enabled (1)', 'Different'])
  expect(cells(wrapper, 'NOT_A_PARAM')).toEqual(['', 'NOT_A_PARAM', '—', '1', 'not on this vehicle'])
  expect(wrapper.find('[data-id="ARMING_CHECK"]').exists()).toBe(false)
  expect(wrapper.get('[data-id="NOT_A_PARAM"] input').attributes('disabled')).toBeDefined()
})

it('shows every row, a group and what a search finds', async () => {
  const wrapper = await comparedWith('RTL_ALT,2000\nFENCE_ENABLE,1\nARMING_CHECK,1\n')

  await wrapper.get('button.compare-only-differences').trigger('click')
  expect(wrapper.find('[data-id="ARMING_CHECK"]').exists()).toBe(true)
  await wrapper.get('.compare-group input').trigger('click')
  await wrapper.findAll('.compare-group [role="option"]').find(option => option.text() === 'FENCE')!.trigger('click')
  expect(shownIds(wrapper)).toEqual(['FENCE_ENABLE', 'FENCE_RADIUS'])
  await wrapper.get('.compare-group input').trigger('click')
  await wrapper.findAll('.compare-group [role="option"]').find((_, i) => i === 0)!.trigger('click')
  await wrapper.get('input.compare-search').setValue('return alt')
  expect(shownIds(wrapper)).toEqual(['RTL_ALT'])
})

it('copies the ticked rows across as changes, with the values to copy', async () => {
  const wrapper = await comparedWith('RTL_ALT,2000\nFENCE_ENABLE,1\n')
  const box = wrapper.get('input[data-copy="RTL_ALT"]')

  expect(box.attributes('aria-label')).toBe('Copy RTL_ALT across')
  expect(wrapper.get('button.compare-stage').attributes('disabled')).toBeDefined()
  await box.trigger('change')
  expect(wrapper.get('.review-status').text())
    .toBe('To copy across: 1. They become drafts; nothing is written until you press Write.')
  await wrapper.get('button.compare-stage').trigger('click')

  expect(wrapper.emitted('stage')).toEqual([[[{ id: 'RTL_ALT', to: 2000 }]]])
})

it('says why a file cannot be compared, and closes', async () => {
  const wrapper = await comparedWith('nothing here')

  expect(wrapper.get('[role="alert"]').text())
    .toBe('This file can\'t be compared: no parameter lines in it (NAME,VALUE or NAME VALUE, one per line)')
  await wrapper.get('button.close-compare').trigger('click')
  expect(wrapper.emitted('close')).toHaveLength(1)
})

it('compares with the firmware\'s defaults, and starts again with another side', async () => {
  const wrapper = await comparedWith('RTL_ALT,2000\n')
  await wrapper.get('input[data-copy="RTL_ALT"]').trigger('change')
  const defaults = new Map(PARAMS.map(param => [param.name, param.name === 'BATT_CAPACITY' ? 3300 : param.value]))
  await wrapper.setProps({ other: { kind: 'defaults', defaults } })
  await flushPromises()

  expect(wrapper.get('h3').text()).toBe('Compared with: Firmware defaults')
  expect(shownIds(wrapper)).toEqual(['BATT_CAPACITY'])
  expect(wrapper.get('button.compare-stage').attributes('disabled')).toBeDefined()
})
