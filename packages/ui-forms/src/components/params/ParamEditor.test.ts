// The detail of the selected parameter: its name and what it is, its field, the reset to its initial value, its description
// with the related parameters, and what the caller puts at the bottom.
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { METADATA, PARAMS, idle } from '../../testing/params'
import { withI18n } from '../../testing/testing'
import ParamDescription from './ParamDescription.vue'
import ParamEditor from './ParamEditor.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const RTL_ALT = { name: 'RTL_ALT', value: 1500, type: 'INT32' }

/**
 * The detail of a parameter of the test vehicle.
 *
 * @param props what else it is given
 * @returns the wrapper
 */
function editor(props: Record<string, unknown> = {}): VueWrapper {
  mounted = mount(ParamEditor, {
    ...withI18n,
    props: { param: RTL_ALT, params: PARAMS, metadata: METADATA, ...props },
    slots: { default: '<p class="bottom">changes</p>' },
    attachTo: document.body,
  })

  return mounted
}

it('says to select a parameter when none is', () => {
  const wrapper = editor({ param: null })

  expect(wrapper.text()).toContain('Select a parameter to see or change it.')
  expect(wrapper.find('.param-edit').exists()).toBe(false)
})

it('heads the detail with the name and what it is, and has its field in the metadata\'s unit', () => {
  const wrapper = editor()

  expect(wrapper.get('.param-name').text()).toBe('RTL_ALT')
  expect(wrapper.get('.param-detail .description').text()).toBe('Return altitude')
  expect((wrapper.get('[data-param="RTL_ALT"] input').element as HTMLInputElement).value).toBe('15')
  expect(wrapper.get('.pane-bottom .bottom').text()).toBe('changes')
})

it('says a draft with the parameter\'s name, and the answer to a conflict', async () => {
  const wrapper = editor({ facts: { vehicle: 1600, draft: 2000, basis: 1500, write: 'idle' } })
  const input = wrapper.get('[data-param="RTL_ALT"] input')

  await input.setValue('25')
  await input.trigger('keydown', { key: 'Enter' })
  const [keep, take] = wrapper.findAll('.conflict-box button')
  await keep?.trigger('click')
  await take?.trigger('click')

  expect(wrapper.emitted('draft')).toEqual([['RTL_ALT', 2500]])
  expect([wrapper.emitted('keep'), wrapper.emitted('take')]).toEqual([[['RTL_ALT']], [['RTL_ALT']]])
})

it('offers the initial value back only when the parameter is not at it, as a draft', async () => {
  const initial = { values: new Map([['RTL_ALT', 1000]]), at: 0 }
  const wrapper = editor({ initial, facts: idle(1500) })

  await wrapper.get('button.reset-one').trigger('click')
  expect(wrapper.emitted('draft')).toEqual([['RTL_ALT', 1000]])
  await wrapper.setProps({ initial: { values: new Map([['RTL_ALT', 1500]]), at: 0 } })
  expect(wrapper.find('button.reset-one').exists()).toBe(false)
})

it('goes back to the list with Escape, and puts the focus in its field when asked', async () => {
  const wrapper = editor()

  await (wrapper.vm as unknown as { focus: () => Promise<void> }).focus()
  expect(document.activeElement).toBe(wrapper.get('[data-param="RTL_ALT"] input').element)
  await wrapper.get('[data-param="RTL_ALT"] input').trigger('keydown', { key: 'Escape' })
  expect(wrapper.emitted('back')).toHaveLength(1)
})

it('is off with the caller\'s reason, and for a parameter the vehicle sets itself', async () => {
  const wrapper = editor({ disabled: true })

  expect(wrapper.get('[data-param="RTL_ALT"] input').attributes('disabled')).toBeDefined()
  await wrapper.setProps({ disabled: false, param: { name: 'STAT_RUNTIME', value: 400, type: 'UINT32' } })
  expect(wrapper.get('[data-param="STAT_RUNTIME"] input').attributes('disabled')).toBeDefined()
})

it('describes the parameter in full, with its range and unit, and lists the related ones to select', async () => {
  const wrapper = editor({ param: { name: 'FENCE_ENABLE', value: 0, type: 'INT8' } })
  const rows = wrapper.findAll('.param-description .row').map(row => row.text())

  expect(rows).toEqual(['Values0  Disabled1  Enabled'])
  expect(wrapper.findAll('.related-item').map(item => item.text())).toEqual(['FENCE_RADIUS'])
  expect(wrapper.get('.related-text').text()).toBe('Circular fence radius')
  await wrapper.get('.related-item').trigger('click')
  expect(wrapper.emitted('select')).toEqual([['FENCE_RADIUS']])
})

it('says where the descriptions come from without metadata, and that the metadata has nothing on one', async () => {
  const wrapper = mount(ParamDescription, { ...withI18n, props: { id: 'RTL_ALT' } })

  expect(wrapper.get('.hint').text()).toBe('Load the parameter metadata to see descriptions.')
  await wrapper.setProps({ id: 'ARMING_CHECK', metadata: METADATA })
  expect(wrapper.get('.hint').text()).toBe('The loaded metadata has nothing on this parameter.')
  await wrapper.setProps({ id: 'RTL_ALT' })
  expect(wrapper.get('.text').text()).toBe('The altitude to climb to before returning home.')
  expect(wrapper.get('.row').text()).toBe('Range200 to 300000 cm')
  await wrapper.setProps({ id: null })
  expect(wrapper.find('.param-description').exists()).toBe(false)
})
