// The parameter list sample: the list over the made-up parameters, a draft written to the pretend vehicle, a favourite, and the
// built-in file loaded and compared.
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { i18n } from '../i18n'
import { DEMO_LIST, DEMO_METADATA } from './demoParamList'
import ParamTableSample from './ParamTableSample.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/**
 * The sample, in the page.
 *
 * @returns the wrapper
 */
function sample(): VueWrapper {
  mounted = mount(ParamTableSample, { global: { plugins: [i18n] }, attachTo: document.body })

  return mounted
}

it('has some forty parameters, each with metadata, and lists them with their groups', () => {
  const wrapper = sample()

  expect(DEMO_LIST.length).toBeGreaterThanOrEqual(40)
  expect(DEMO_LIST.every(param => DEMO_METADATA.has(param.name))).toBe(true)
  expect(wrapper.findAll('.param-list tbody tr[data-id]')).toHaveLength(DEMO_LIST.length)
  expect(wrapper.get('[data-group="*favourites"] .count').text()).toBe('2')
})

it('makes a draft of a change in the detail, lists it, and writes it to the pretend vehicle', async () => {
  const wrapper = sample()

  await wrapper.get('[data-id="RTL_ALT"]').trigger('click')
  const input = wrapper.get('.detail [data-param="RTL_ALT"] input')
  await input.setValue('20')
  await input.trigger('keydown', { key: 'Enter' })
  expect(wrapper.get('.param-list [data-id="RTL_ALT"] td.num').classes()).toContain('draft')
  expect(wrapper.findAll('.staged-row').map(row => row.attributes('data-id'))).toEqual(['RTL_ALT'])
  await wrapper.get('button.write-staged').trigger('click')

  expect(wrapper.find('.staged-row').exists()).toBe(false)
  expect(wrapper.get('.param-list [data-id="RTL_ALT"] td.num').text()).toBe('2000')
  expect(wrapper.get('[data-id="RTL_ALT"] td.num').classes()).toContain('changed')
})

it('stars a parameter into the favourites', async () => {
  const wrapper = sample()

  await wrapper.get('[data-id="FENCE_ENABLE"] .star button').trigger('click')

  expect(wrapper.get('[data-group="*favourites"] .count').text()).toBe('3')
})

it('reviews the built-in file and takes a ticked change as a draft, and compares with the defaults', async () => {
  const wrapper = sample()

  await wrapper.get('.param-files .trigger').trigger('click')
  await wrapper.get('button.load-file').trigger('click')
  await wrapper.get('[data-pick="BATT_CAPACITY"]').trigger('change')
  await wrapper.get('button.apply').trigger('click')
  expect(wrapper.findAll('.staged-row').map(row => row.attributes('data-id'))).toEqual(['BATT_CAPACITY'])
  await wrapper.get('.param-files .trigger').trigger('click')
  await wrapper.get('button.compare-defaults').trigger('click')

  expect(wrapper.find('.review').exists()).toBe(false)
  expect(wrapper.get('.compare h3').text()).toBe('Compared with: Firmware defaults')
})
