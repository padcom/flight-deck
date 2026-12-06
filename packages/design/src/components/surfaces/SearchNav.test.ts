import { mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import SearchNav from './SearchNav.vue'

afterEach(() => {
  document.body.innerHTML = ''
})

/** A group with two places, and a place at the top. */
const ITEMS = [
  { id: 'mand', label: 'Mandatory Hardware', children: [{ id: 'compass', label: 'Compass' }, { id: 'radio', label: 'Radio' }] },
  { id: 'planner', label: 'Planner' },
]

/**
 * The navigation, with the compass shown.
 *
 * @returns the component
 */
function nav() {
  return mount(SearchNav, {
    props: { label: 'Pages', searchLabel: 'Search', emptyText: 'Nothing found', items: ITEMS, current: 'compass' },
    attachTo: document.body,
  })
}

it('is a named navigation with a search and a button for each place, the one shown marked as the current page', () => {
  const wrapper = nav()
  expect(wrapper.element.tagName).toBe('NAV')
  expect(wrapper.attributes('aria-label')).toBe('Pages')
  expect(wrapper.find('input').attributes('aria-label')).toBe('Search')
  expect(wrapper.findAll('[data-nav-item]').map(b => b.text())).toEqual(['Mandatory Hardware', 'Compass', 'Radio', 'Planner'])
  expect(wrapper.findAll('[aria-current="page"]').map(b => b.text())).toEqual(['Compass'])
})

it('says which place was chosen by a click, and by Enter in the search (the first one kept)', async () => {
  const wrapper = nav()
  await wrapper.find('[data-nav-item="planner"]').trigger('click')
  await wrapper.find('input').setValue('rad')
  expect(wrapper.findAll('[data-nav-item]').map(b => b.attributes('data-nav-item'))).toEqual(['mand', 'radio'])
  await wrapper.find('input').trigger('keydown', { key: 'Enter' })
  expect(wrapper.emitted('select')).toEqual([['planner'], ['mand']])
})

it('says so when the search keeps nothing', async () => {
  const wrapper = nav()
  await wrapper.find('input').setValue('gimbal')
  expect(wrapper.findAll('[data-nav-item]')).toEqual([])
  expect(wrapper.find('[role="status"]').text()).toBe('Nothing found')
})

it('moves the focus with Down from the search, then Down, Up, End and Home between the places', async () => {
  const wrapper = nav()
  const focused = () => document.activeElement?.getAttribute('data-nav-item')
  await wrapper.find('input').trigger('keydown', { key: 'ArrowDown' })
  expect(focused()).toBe('mand')
  const press = (key: string) => wrapper.find(`[data-nav-item="${focused()}"]`).trigger('keydown', { key })
  await press('ArrowDown')
  expect(focused()).toBe('compass')
  await press('ArrowUp')
  expect(focused()).toBe('mand')
  await press('End')
  expect(focused()).toBe('planner')
  await press('Home')
  expect(focused()).toBe('mand')
})

it('clears the search when a place it hides becomes the current one', async () => {
  const wrapper = nav()
  await wrapper.find('input').setValue('rad')
  await wrapper.setProps({ current: 'planner' })
  expect(wrapper.find<HTMLInputElement>('input').element.value).toBe('')
  expect(wrapper.findAll('[data-nav-item]')).toHaveLength(4)
})
