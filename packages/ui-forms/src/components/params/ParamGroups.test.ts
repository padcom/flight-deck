// The groups of the list: All, the user's own and the groups with their counts, the grouping by the metadata, the keys.
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { METADATA, PARAMS } from '../../testing/params'
import { withI18n } from '../../testing/testing'
import ParamGroups from './ParamGroups.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/**
 * The groups of the test vehicle.
 *
 * @param props what else they are given
 * @returns the wrapper
 */
function groups(props: Record<string, unknown> = {}): VueWrapper {
  mounted = mount(ParamGroups, { ...withI18n, props: { params: PARAMS, ...props }, attachTo: document.body })

  return mounted
}

/**
 * Each group's name and count.
 *
 * @param wrapper the groups
 * @returns the texts
 */
const listed = (wrapper: VueWrapper) => wrapper.findAll('button.param-group').map(button => button.text())

it('lists All, the user\'s own groups and the groups by name, with their counts, OTHER last', () => {
  const wrapper = groups({ favourites: ['RTL_ALT', 'GONE'], recent: ['FENCE_ENABLE'] })

  expect(listed(wrapper)).toEqual([
    'All8', 'Favourites1', 'Recently used1', 'ARMING1', 'BATT2', 'FENCE2', 'RTL1', 'STAT1', 'SYSID1',
  ])
  expect(wrapper.get('[data-group="*favourites"]').attributes('title')).toBe('1 of your favourites is not on this vehicle.')
  expect(wrapper.get('[data-group=""]').attributes('aria-pressed')).toBe('true')
})

it('counts what the view lists, and leaves the user\'s own groups out when asked', () => {
  const wrapper = groups({ metadata: METADATA, view: 'standard', own: false })

  expect(listed(wrapper)).toEqual(['All6', 'ARMING1', 'BATT0', 'FENCE2', 'RTL1', 'STAT1', 'SYSID1'])
})

it('chooses a group with a click, and clears the search with it', async () => {
  const wrapper = groups({ query: 'rtl' })

  await wrapper.get('[data-group="FENCE"]').trigger('click')

  expect(wrapper.emitted('update:query')).toEqual([['']])
  expect(wrapper.emitted('update:group')).toEqual([['FENCE']])
})

it('offers the grouping by the metadata when it has groups', async () => {
  const metadata = new Map([['RTL_ALT', { group: 'ArduCopter' }], ['FENCE_ENABLE', { group: 'ArduCopter' }]])
  const wrapper = groups({ metadata, groupBy: 'metadata' })

  expect(wrapper.find('.group-by').exists()).toBe(true)
  expect(listed(wrapper)).toContain('ArduCopter2')
  await wrapper.setProps({ metadata: new Map() })
  expect(wrapper.find('.group-by').exists()).toBe(false)
})

it('moves between the groups with the keys, one tab stop, and leaves for the list with Escape', async () => {
  const wrapper = groups()
  const all = wrapper.get('[data-group=""]')

  expect(wrapper.findAll('button.param-group[tabindex="0"]')).toHaveLength(1)
  await all.trigger('keydown', { key: 'ArrowDown' })
  expect(document.activeElement?.getAttribute('data-group')).toBe('*favourites')
  await all.trigger('keydown', { key: 'End' })
  expect(document.activeElement?.getAttribute('data-group')).toBe('SYSID')
  await all.trigger('keydown', { key: 'Escape' })
  expect(wrapper.emitted('leave')).toHaveLength(1)
})
