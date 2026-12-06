// The field every number is typed in: it shows a number rounded and tells only what is typed.
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import NumberInput from './NumberInput.vue'

it('shows the number rounded, and does not change it by itself', async () => {
  const wrapper = mount(NumberInput, { props: { modelValue: Math.fround(35.1) } })
  expect(wrapper.find('input').element.value).toBe('35.1')
  await wrapper.setProps({ modelValue: 0.1000000004 })
  expect(wrapper.find('input').element.value).toBe('0.1')
  await wrapper.find('input').trigger('blur')
  expect(wrapper.emitted('update:modelValue')).toBeUndefined()
})

it('tells the number that is typed, and keeps the text as it was typed', async () => {
  const wrapper = mount(NumberInput, { props: { modelValue: 1 } })
  await wrapper.find('input').setValue('2,50')
  await wrapper.setProps({ modelValue: 2.5 })
  expect(wrapper.emitted('update:modelValue')).toEqual([[2.5]])
  expect(wrapper.find('input').element.value).toBe('2,50')
  await wrapper.find('input').setValue('2x')
  expect(wrapper.emitted('update:modelValue')).toEqual([[2.5], [null]])
  expect(wrapper.find('input').attributes('aria-invalid')).toBe('true')
})

it('shows a place to its decimals, and the text of a caller that holds it', async () => {
  const wrapper = mount(NumberInput, { props: { modelValue: 52.23028441, decimals: 7 } })
  expect(wrapper.find('input').element.value).toBe('52.2302844')
  await wrapper.setProps({ text: '52.' })
  expect(wrapper.find('input').element.value).toBe('52.')
  await wrapper.setProps({ text: null })
  expect(wrapper.find('input').element.value).toBe('52.2302844')
})
