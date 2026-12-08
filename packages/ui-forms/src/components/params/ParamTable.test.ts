// The parameter list: rows from the props, the search, the groups, the view, "Modified from default", the keys, the star, a
// draft's mark, what an empty list says, and the reset to the initial values.
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { METADATA, PARAMS, idle } from '../../testing/params'
import { withI18n } from '../../testing/testing'
import ParamTable from './ParamTable.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/**
 * The list over the test vehicle.
 *
 * @param props what else it is given
 * @returns the wrapper
 */
function list(props: Record<string, unknown> = {}): VueWrapper {
  mounted = mount(ParamTable, { ...withI18n, props: { params: PARAMS, ...props }, attachTo: document.body })

  return mounted
}

/**
 * The names of the rows that are drawn.
 *
 * @param wrapper the list
 * @returns the names
 */
const names = (wrapper: VueWrapper): (string | undefined)[] => wrapper.findAll('tbody tr[data-id]')
  .map(row => row.attributes('data-id'))

it('draws a row for each parameter, its group dimmed, its value, and says how many there are', () => {
  const wrapper = list()

  expect(names(wrapper)).toEqual(PARAMS.map(param => param.name))
  expect(wrapper.get('[data-id="RTL_ALT"] .prefix').text()).toBe('RTL_')
  expect(wrapper.get('[data-id="BATT_LOW_VOLT"] td.num').text()).toBe('10.5')
  expect(wrapper.get('.list-status').text()).toBe('8 parameters')
  expect(wrapper.find('th.star').exists()).toBe(true)
  expect(wrapper.find('.meaning').exists()).toBe(false)
})

it('has a Meaning column with metadata, and finds by the name or by what a parameter does, the words marked', async () => {
  const wrapper = list({ metadata: METADATA })

  expect(wrapper.get('[data-id="RTL_ALT"] .meaning').text()).toBe('Return altitude')
  await wrapper.setProps({ query: 'climb' })

  expect(names(wrapper)).toEqual(['RTL_ALT'])
  expect(wrapper.get('[data-id="RTL_ALT"] mark').text().toLowerCase()).toBe('climb')
  expect(wrapper.get('.list-status').text()).toBe('1 of 8 parameters')
  expect(wrapper.emitted('update:selected')?.at(-1)).toEqual(['RTL_ALT'])
})

it('has the name of a value, or its unit, between the value and the meaning, and follows a draft', async () => {
  const wrapper = list({ metadata: METADATA })
  const said = (id: string): string[] => wrapper.findAll(`[data-id="${id}"] td:not(.star)`).map(cell => cell.text())

  expect(said('FENCE_ENABLE')).toEqual(['0', 'Disabled', 'Fence enable'])
  expect(said('RTL_ALT')).toEqual(['1500', 'cm', 'Return altitude'])
  expect(said('ARMING_CHECK')).toEqual(['1', '', ''])
  await wrapper.setProps({ facts: { FENCE_ENABLE: { ...idle(0), draft: 1 } } })
  expect(said('FENCE_ENABLE')).toEqual(['1', 'Enabled', 'Fence enable'])
})

it('lists a group, the favourites and the recently used, and says why an own group is empty', async () => {
  const wrapper = list({ group: 'FENCE' })

  expect(names(wrapper)).toEqual(['FENCE_ENABLE', 'FENCE_RADIUS'])
  await wrapper.setProps({ group: '*favourites', favourites: ['RTL_ALT', 'NOT_HERE'] })
  expect(names(wrapper)).toEqual(['RTL_ALT'])
  expect(wrapper.get('[data-id="RTL_ALT"] .star button').attributes('aria-pressed')).toBe('true')
  await wrapper.setProps({ group: '*recent', recent: ['SYSID_THISMAV', 'ARMING_CHECK'] })
  expect(names(wrapper)).toEqual(['SYSID_THISMAV', 'ARMING_CHECK'])
  await wrapper.setProps({ group: '*favourites', favourites: [] })
  expect(wrapper.get('.kit-empty .title').text()).toContain('No favourites yet')
})

it('takes a group that is gone as All', () => {
  expect(names(list({ group: 'NOPE' }))).toHaveLength(PARAMS.length)
})

it('leaves out the advanced parameters in Standard, and says so when a group has only those', async () => {
  const wrapper = list({ metadata: METADATA, view: 'standard' })

  expect(names(wrapper)).not.toContain('BATT_CAPACITY')
  expect(names(wrapper)).toContain('ARMING_CHECK')
  await wrapper.setProps({ group: 'BATT' })
  expect(wrapper.text()).toContain('Standard view hides these parameters')
  await wrapper.get('button.show-full').trigger('click')

  expect(wrapper.emitted('update:view')).toEqual([['full']])
})

it('lists only the parameters modified from default when asked and the defaults are known, else says why', async () => {
  const defaults = new Map(PARAMS.map(param => [param.name, param.name === 'RTL_ALT' ? 1000 : param.value]))
  const wrapper = list({ defaults, modifiedOnly: true })

  expect(names(wrapper)).toEqual(['RTL_ALT'])
  await wrapper.setProps({ group: 'FENCE' })
  expect(wrapper.text()).toContain('No modified parameter here')
  await wrapper.get('button.show-unmodified').trigger('click')
  expect(wrapper.emitted('update:modifiedOnly')).toEqual([[false]])
  await wrapper.setProps({ defaults: null, group: '' })
  expect(names(wrapper)).toHaveLength(PARAMS.length)
})

it('offers to show all when nothing matches the search, and says what to do with no parameters', async () => {
  const wrapper = list({ query: 'zzzz' })

  expect(wrapper.text()).toContain('No parameter matches')
  await wrapper.get('button.clear-search').trigger('click')
  expect(wrapper.emitted('update:query')).toEqual([['']])
  await wrapper.setProps({ params: [], list: 'loading' })
  expect(wrapper.text()).toContain('The parameters are on their way.')
  expect(wrapper.get('.list-status').text()).toBe('Downloading the parameters…')
})

it('moves the selection with the keys, says where it is, and opens the selected parameter with Enter', async () => {
  const wrapper = list({ 'selected': 'ARMING_CHECK', 'onUpdate:selected': (id: string) => wrapper.setProps({ selected: id }) })
  const table = wrapper.get('table')

  await table.trigger('keydown', { key: 'ArrowDown' })
  expect((wrapper.props() as { selected: unknown }).selected).toBe('BATT_CAPACITY')
  await table.trigger('keydown', { key: 'End' })
  expect((wrapper.props() as { selected: unknown }).selected).toBe('SYSID_THISMAV')
  expect(wrapper.get('.selection-status').text()).toBe('SYSID_THISMAV, 8 of 8')
  expect(table.attributes('aria-activedescendant')).toBe(wrapper.get('[data-id="SYSID_THISMAV"]').attributes('id'))
  await table.trigger('keydown', { key: 'Enter' })

  expect(wrapper.emitted('open')).toEqual([['SYSID_THISMAV']])
  expect(wrapper.emitted('use')).toEqual([['SYSID_THISMAV']])
})

it('is moved from outside too (the search\'s arrows), and selects the first row when it takes the focus', async () => {
  const wrapper = list()
  const exposed = wrapper.vm as unknown as { move: (key: string) => boolean, focus: () => void }

  exposed.focus()
  expect(wrapper.emitted('update:selected')?.at(-1)).toEqual(['ARMING_CHECK'])
  await wrapper.setProps({ selected: 'ARMING_CHECK' })
  expect(exposed.move('ArrowDown')).toBe(true)
  expect(wrapper.emitted('update:selected')?.at(-1)).toEqual(['BATT_CAPACITY'])
  expect(exposed.move('x')).toBe(false)
})

it('selects a clicked row, one of the recently used, and stars a parameter by its star or by *', async () => {
  const wrapper = list({ selected: 'RTL_ALT' })

  await wrapper.get('[data-id="FENCE_ENABLE"]').trigger('click')
  expect(wrapper.emitted('update:selected')?.at(-1)).toEqual(['FENCE_ENABLE'])
  expect(wrapper.emitted('use')).toEqual([['FENCE_ENABLE']])
  await wrapper.get('[data-id="BATT_CAPACITY"] .star button').trigger('click')
  await wrapper.get('table').trigger('keydown', { key: '*' })

  // Without a listener of its own the list keeps the selection itself: the click moved it.
  expect(wrapper.emitted('star')).toEqual([['BATT_CAPACITY'], ['FENCE_ENABLE']])
  expect(wrapper.get('.favourite-status').text()).toBe('FENCE_ENABLE added to the favourites')
})

it('has no star and no own groups when the caller says so', () => {
  const wrapper = list({ own: false, group: '*favourites' })

  expect(wrapper.find('th.star').exists()).toBe(false)
  expect(names(wrapper)).toHaveLength(PARAMS.length)
})

it('shows a draft in place of the vehicle\'s value, marked, and a value changed from its initial one', () => {
  const initial = { values: new Map([['FENCE_RADIUS', 100]]), at: 0 }
  const wrapper = list({ facts: { RTL_ALT: { ...idle(1500), draft: 2000, basis: 1500 } }, initial })
  const draft = wrapper.get('[data-id="RTL_ALT"] td.num')
  const changed = wrapper.get('[data-id="FENCE_RADIUS"] td.num')

  expect([draft.text(), draft.classes()]).toEqual(['2000', expect.arrayContaining(['draft'])])
  expect(draft.attributes('title')).toBe('Modified: the vehicle has 1500')
  expect(changed.classes()).toContain('changed')
  expect(changed.attributes('title')).toBe('Changed from its initial value 100')
})

it('resets the changed parameters to their initial values, but the vehicle\'s own counters', async () => {
  const values = new Map([['RTL_ALT', 1000], ['STAT_RUNTIME', 1], ['FENCE_ENABLE', 0]])
  const initial = { values, at: Date.UTC(2026, 0, 1, 9, 5, 3) }
  const wrapper = list({ initial })

  expect(wrapper.get('button.reset-all').text()).toBe('Reset 1 changed parameter to its initial value')
  await wrapper.get('button.reset-all').trigger('click')
  expect(wrapper.emitted('reset')).toEqual([[[{ id: 'RTL_ALT', to: 1000 }]]])
  await wrapper.setProps({ disabled: true })
  expect(wrapper.get('button.reset-all').attributes('disabled')).toBeDefined()
  expect(wrapper.get('.initial-status').text()).toMatch(/^Initial values: downloaded \d\d:\d\d:\d\d$/u)
})
