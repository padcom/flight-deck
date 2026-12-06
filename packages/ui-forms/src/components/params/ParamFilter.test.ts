// The search of the list, its filters and the marks of a match.
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { withI18n } from '../../testing/testing'
import Marked from './Marked.vue'
import ModifiedFilter from './ModifiedFilter.vue'
import ParamFilter from './ParamFilter.vue'
import ParamFilters from './ParamFilters.vue'
import ParamView from './ParamView.vue'

it('says what is typed, clears it with Escape or its button, and opens the selected result with Enter', async () => {
  const wrapper = mount(ParamFilter, { ...withI18n, props: { modelValue: 'rtl' } })
  const input = wrapper.get('input')

  await input.setValue('batt')
  await input.trigger('keydown', { key: 'Enter' })
  await wrapper.get('button.clear-filter').trigger('click')
  await input.setValue('fence')
  await input.trigger('keydown', { key: 'Escape' })

  expect(wrapper.emitted('update:modelValue')).toEqual([['batt'], [''], ['fence'], ['']])
  expect(wrapper.emitted('open')).toHaveLength(1)
  expect(input.attributes('aria-label')).toBe('Search by name or what it does')
})

it('moves the list\'s selection with the arrows while the typing goes on, unless a modifier is held', async () => {
  const navigate = vi.fn(() => true)
  const wrapper = mount(ParamFilter, { ...withI18n, props: { navigate } })
  const input = wrapper.get('input')

  await input.trigger('keydown', { key: 'ArrowDown' })
  await input.trigger('keydown', { key: 'PageUp' })
  await input.trigger('keydown', { key: 'ArrowDown', shiftKey: true })
  await input.trigger('keydown', { key: 'Home' })

  expect(navigate.mock.calls).toEqual([['ArrowDown'], ['PageUp']])
})

it('marks the searched words in a text', () => {
  const wrapper = mount(Marked, { props: { text: 'Return altitude', tokens: ['alt'] } })

  expect(wrapper.get('mark').text()).toBe('alt')
  expect(wrapper.html({ raw: true })).toBe('Return <mark>alt</mark>itude')
})

it('offers "Modified from default" only with the defaults, saying why not', async () => {
  const wrapper = mount(ModifiedFilter, { ...withI18n, props: { available: false } })

  expect(wrapper.get('input').attributes('disabled')).toBeDefined()
  expect(wrapper.get('.modified-filter').attributes('title')).toContain('Defaults unknown')
  await wrapper.setProps({ available: true })
  await wrapper.get('input').setValue(true)
  expect(wrapper.emitted('update:modelValue')).toEqual([[true]])
})

it('offers the view only when the metadata tells standard from advanced', async () => {
  const wrapper = mount(ParamView, { ...withI18n, props: { available: false } })

  expect(wrapper.find('.param-view').exists()).toBe(false)
  await wrapper.setProps({ available: true })
  await wrapper.get('input[value="standard"]').setValue(true)
  expect(wrapper.emitted('update:modelValue')).toEqual([['standard']])
})

it('counts the filters that are on, on the button that holds them', async () => {
  const props = { modifiedAvailable: true, viewAvailable: true, modifiedOnly: true, view: 'standard' as const }
  const wrapper = mount(ParamFilters, { ...withI18n, props, attachTo: document.body })

  expect(wrapper.get('.trigger .count').text()).toBe('2')
  await wrapper.setProps({ modifiedAvailable: false })
  expect(wrapper.get('.trigger .count').text()).toBe('1')
  await wrapper.get('.trigger').trigger('click')
  expect(wrapper.find('.modified-filter').exists()).toBe(true)
  wrapper.unmount()
})
