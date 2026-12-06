// The review of a parameter file or a snapshot: what it would change, why a change cannot be made, the ticks, the notes.
import { type VueWrapper, mount } from '@vue/test-utils'
import { saveSnapshot } from '@flight-deck/param-metadata'
import { afterEach, expect, it } from 'vitest'
import { METADATA, PARAMS } from '../../testing/params'
import { withI18n } from '../../testing/testing'
import SnapshotImport from './SnapshotImport.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const VEHICLE = { sysid: 1, compid: 1, type: 'QUADROTOR', autopilot: 'ARDUPILOTMEGA' }

/**
 * The review of a file's text against the test vehicle.
 *
 * @param text the text
 * @returns the wrapper
 */
function reviewOf(text: string): VueWrapper {
  mounted = mount(SnapshotImport, { ...withI18n, props: { text, params: PARAMS, metadata: METADATA, vehicle: VEHICLE } })

  return mounted
}

it('lists what a file would change, why a change cannot be made, and what the metadata finds unusual', () => {
  const wrapper = reviewOf('RTL_ALT,900000\nFENCE_ENABLE,300\nNOT_A_PARAM,1\nSTAT_RUNTIME,0\nBATT_CAPACITY,5200\n')
  const result = (id: string) => wrapper.get(`[data-id="${id}"] .result`).text()

  expect(wrapper.get('h3').text()).toBe('Parameter file: ArduPilot .param (NAME,VALUE)')
  expect(wrapper.get('.review-head p').text()).toBe('Different: 3; already the same: 1. Tick the ones to take.')
  expect(wrapper.get('.review-bookkeeping').text())
    .toBe('Left out: 1 the vehicle keeps changing by itself (counters such as STAT_RUNTIME).')
  expect(wrapper.find('[data-id="STAT_RUNTIME"]').exists()).toBe(false)
  expect(result('RTL_ALT')).toBe('Outside the usual range 200–300000 cm. Check it before you write it.')
  expect(result('FENCE_ENABLE')).toBe('INT8 goes from -128 to 127')
  expect(result('NOT_A_PARAM')).toBe('not on this vehicle')
  expect(wrapper.get('[data-pick="NOT_A_PARAM"]').attributes('disabled')).toBeDefined()
  expect(wrapper.get('[data-id="NOT_A_PARAM"] .old').text()).toBe('—')
})

it('lists a read-only parameter that is not a counter, as not written', () => {
  const metadata = new Map(METADATA).set('BATT_CAPACITY', { description: 'Battery capacity', readOnly: true })
  const props = { text: 'BATT_CAPACITY,1\n', params: PARAMS, metadata, vehicle: VEHICLE }
  mounted = mount(SnapshotImport, { ...withI18n, props })

  expect(mounted.get('[data-id="BATT_CAPACITY"] .result').text()).toBe('read-only: the vehicle sets it itself')
  expect(mounted.find('.review-bookkeeping').exists()).toBe(false)
})

it('takes the ticked changes as drafts, nothing ticked at first', async () => {
  const wrapper = reviewOf('RTL_ALT,2000\nFENCE_ENABLE,1\n')

  expect(wrapper.get('.review-status').text()).toBe('Tick the changes you want.')
  expect(wrapper.get('button.apply').attributes('disabled')).toBeDefined()
  await wrapper.get('[data-pick="FENCE_ENABLE"]').trigger('change')
  expect(wrapper.get('.review-status').text()).toBe('1 ticked. They become drafts; nothing is written until you press Write.')
  await wrapper.get('button.apply').trigger('click')
  await wrapper.get('button.close-import').trigger('click')

  expect(wrapper.emitted('stage')).toEqual([[[{ id: 'FENCE_ENABLE', to: 1 }]]])
  expect(wrapper.emitted('close')).toHaveLength(1)
})

it('ticks every change that can be made with Select all, and none again', async () => {
  const wrapper = reviewOf('RTL_ALT,2000\nFENCE_ENABLE,1\nNOT_A_PARAM,1\n')
  const all = wrapper.get<HTMLInputElement>('[data-pick-all]')

  expect(wrapper.get('.review-pick-all').text()).toBe('Select all (2)')
  await wrapper.get('[data-pick="RTL_ALT"]').trigger('change')
  expect([all.element.checked, all.element.indeterminate]).toEqual([false, true])
  await all.trigger('change')
  expect([all.element.checked, all.element.indeterminate]).toEqual([true, false])
  expect(wrapper.get<HTMLInputElement>('[data-pick="NOT_A_PARAM"]').element.checked).toBe(false)
  await wrapper.get('button.apply').trigger('click')
  expect(wrapper.emitted('stage')).toEqual([[[{ id: 'RTL_ALT', to: 2000 }, { id: 'FENCE_ENABLE', to: 1 }]]])
  await all.trigger('change')
  expect(all.element.checked).toBe(false)
  expect(wrapper.get('button.apply').attributes('disabled')).toBeDefined()
})

it('offers no Select all when no change can be made', () => {
  expect(reviewOf('NOT_A_PARAM,1\n').find('[data-pick-all]').exists()).toBe(false)
})

it('notes a name twice and a line that is not a parameter, and says a snapshot is of another vehicle', async () => {
  const wrapper = reviewOf('RTL_ALT,1\nRTL_ALT,2\njunk here\n')

  expect(wrapper.findAll('.review-notes li').map(note => note.text())).toEqual([
    'RTL_ALT is on lines 1, 2: the value on line 2 is used.',
    'Line 3 is not a parameter, left out: junk here',
  ])
  const params = [{ id: 'RTL_ALT', kind: 'int' as const, type: 'INT32', value: 3000 }]
  await wrapper.setProps({ text: saveSnapshot(params, { ...VEHICLE, type: 'FIXED_WING' }, new Date('2026-01-02T03:04:05Z')) })

  expect(wrapper.get('h3').text()).toBe('Snapshot from 2026-01-02T03:04:05.000Z')
  expect(wrapper.get('.review-warning').text())
    .toBe('It was saved from a FIXED_WING (ARDUPILOTMEGA); this is a QUADROTOR (ARDUPILOTMEGA).')
})

it('says why a text cannot be loaded', () => {
  expect(reviewOf('{').get('[role="alert"]').text()).toBe('This file can\'t be loaded: not JSON')
  expect(reviewOf('{"format":"x"}').get('[role="alert"]').text())
    .toBe('This file can\'t be loaded: not a Flight Deck parameter snapshot')
})
