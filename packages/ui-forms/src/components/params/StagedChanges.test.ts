// The changes to write: from the parameters' facts, with how each write goes, a way to take one out, and the write button.
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { idle } from '../../testing/params'
import { withI18n } from '../../testing/testing'
import StagedChanges from './StagedChanges.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const FACTS = {
  RTL_ALT: { ...idle(1500), draft: 2000, basis: 1500 },
  FENCE_ENABLE: idle(0),
  BATT_CAPACITY: { ...idle(5200), draft: 5200, basis: 5200 },
  ARMING_CHECK: { ...idle(1), draft: 0, basis: 1 },
}

/**
 * The changes of some facts.
 *
 * @param props what they are given
 * @returns the wrapper
 */
function staged(props: Record<string, unknown> = {}): VueWrapper {
  mounted = mount(StagedChanges, { ...withI18n, props: { facts: FACTS, ...props }, attachTo: document.body })

  return mounted
}

it('lists the drafts that are not the vehicle\'s value, in the order of the names, from and to', () => {
  const wrapper = staged()

  expect(wrapper.findAll('.staged-row').map(row => row.attributes('data-id'))).toEqual(['ARMING_CHECK', 'RTL_ALT'])
  expect(wrapper.get('[data-id="RTL_ALT"] .values').text()).toBe('1500 → 2000')
  expect(wrapper.get('button.write-staged').text()).toBe('Write 2 and verify')
})

it('writes them, selects one by its name, and takes one out, the focus going to the next trash can', async () => {
  const wrapper = staged()

  await wrapper.get('button.write-staged').trigger('click')
  await wrapper.get('[data-id="RTL_ALT"] .name').trigger('click')
  await wrapper.get('[data-id="ARMING_CHECK"] .discard').trigger('click')

  expect(wrapper.emitted('write')).toEqual([[['ARMING_CHECK', 'RTL_ALT']]])
  expect(wrapper.emitted('select')).toEqual([['RTL_ALT']])
  expect(wrapper.emitted('discard')).toEqual([['ARMING_CHECK']])
  expect(wrapper.get('[data-id="RTL_ALT"] .discard').attributes('aria-label')).toBe('Discard RTL_ALT')
})

it('says the focus has nowhere to go when the last change was taken out', async () => {
  // The caller drops the draft as it is told, as an app does.
  const wrapper = staged({ facts: { RTL_ALT: FACTS.RTL_ALT }, onDiscard: () => wrapper.setProps({ facts: {} }) })

  await wrapper.get('.discard').trigger('click')
  await new Promise(resolve => {
    setTimeout(resolve, 0)
  })

  expect(wrapper.emitted('empty')).toBeDefined()
})

it('says a write under way politely, without a way to take one out, and a rejected one at once, with why', async () => {
  const wrapper = staged({ facts: { ...FACTS, RTL_ALT: { ...FACTS.RTL_ALT, write: 'writing' } } })

  expect(wrapper.get('[role="status"]').text()).toBe('Writing… waiting for the vehicle to read each value back.')
  expect(wrapper.find('.discard').exists()).toBe(false)
  expect(wrapper.get('button.write-staged').attributes('disabled')).toBeDefined()
  const rejected = { RTL_ALT: { ...FACTS.RTL_ALT, write: 'rejected' } }
  await wrapper.setProps({ facts: rejected, rejections: { RTL_ALT: 'out of range.' } })

  expect(wrapper.get('.staged-status.warn').text()).toBe('RTL_ALT was not confirmed: out of range.')
  expect(wrapper.get('[data-id="RTL_ALT"] .line').text()).toBe('✕ out of range.')
})

it('is off for the app\'s reasons, and says why a write is refused', () => {
  const wrapper = staged({ disabled: true, refusal: 'Disarm the vehicle first.' })

  expect(wrapper.get('button.write-staged').attributes('disabled')).toBeDefined()
  expect(wrapper.get('.staged-refused').text()).toBe('Disarm the vehicle first.')
})
