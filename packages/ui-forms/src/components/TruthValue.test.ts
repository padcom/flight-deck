import { expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import TruthValue from './TruthValue.vue'
import { withI18n } from '../testing/testing'

type Props = InstanceType<typeof TruthValue>['$props']

/**
 * A truth value in one of its states.
 *
 * @param props the props besides the label
 * @returns the wrapper
 */
function truth(props: Omit<Props, 'label'>) {
  return mount(TruthValue, { ...withI18n, props: { label: 'Battery', ...props } })
}

it('a value in each of the five states: live: the value, nothing to say about it, no pattern', () => {
  const live = truth({ state: 'live', value: '12.54 V' })

  expect(live.get('.value').text()).toBe('12.54 V')
  expect(live.find('.note').exists()).toBe(false)
  expect(live.classes()).not.toContain('hatched')
})

it('a value in each of the five states: stale: says how old it is in words, and is hatched', () => {
  const stale = truth({ state: 'stale', value: '12.54 V', ageMs: 6200 })

  expect(stale.get('.note').text()).toBe('stale, 6 s old')
  expect(stale.get('.value').text()).toBe('12.54 V')
  expect(stale.classes()).toContain('hatched')
})

it('a value in each of the five states: last heard: says so in words, keeps the value, and is hatched', () => {
  const last = truth({ state: 'last-heard', value: '12.54 V' })

  expect(last.get('.note').text()).toBe('last heard')
  expect(last.get('.value').text()).toBe('12.54 V')
  expect(last.classes()).toContain('hatched')
})

it('never reported: a dash, never a made-up zero, whatever value it is given', () => {
  const never = truth({ state: 'never', value: '0 V' })

  expect(never.get('.value [aria-hidden="true"]').text()).toBe('—')
  expect(never.text()).not.toContain('0 V')
  expect(never.find('.note').exists()).toBe(false)
  expect(never.classes()).not.toContain('hatched')
})

it('never reported: says so in words for a screen reader, which can skip a lone dash', () => {
  const never = truth({ state: 'never' })
  const hidden = never.get('.value .visually-hidden')

  expect(hidden.text()).toBe('not reported')
  expect(truth({ state: 'live' }).get('.value .visually-hidden').text()).toBe('not reported')
})

it('a value that was never reported, and one that was written: verified write: says it was read back', () => {
  const verified = truth({ state: 'verified', value: '✓ 300' })

  expect(verified.get('.note').text()).toBe('read back')
  expect(verified.get('.value').text()).toBe('✓ 300')
})

it('a value without a value: shows a dash in any state that has no value to show', () => {
  expect(truth({ state: 'live' }).get('.value [aria-hidden="true"]').text()).toBe('—')
  expect(truth({ state: 'stale', ageMs: 4000 }).get('.value [aria-hidden="true"]').text()).toBe('—')
})

it('a value without a value: says only "stale" for a stale value whose age is not known, not "0 s old"', () => {
  expect(truth({ state: 'stale', value: '1' }).get('.note').text()).toBe('stale')
})

it('a value without a value: says its state in an attribute and its label and help as written', () => {
  const value = truth({ state: 'stale', value: '1', ageMs: 3500, help: 'Marked with text and pattern' })

  expect(value.attributes('data-state')).toBe('stale')
  expect(value.get('.label').text()).toBe('Battery')
  expect(value.get('.help').text()).toBe('Marked with text and pattern')
})

it('a reported value that is not good: says so with an icon and a word beside the value, not by colour alone', () => {
  const weak = truth({ state: 'live', value: '92%', status: { level: 'warn', word: 'weak' } })

  expect(weak.get('.value').text()).toBe('92% weak')
  expect(weak.get('.status').text()).toBe('weak')
  expect(weak.find('.status .icon').exists()).toBe(true)
  expect(weak.classes()).toContain('warn')
})

it('a reported value that is not good: has neither without a status, and none when the value was never reported', () => {
  expect(truth({ state: 'live', value: '100%' }).find('.status').exists()).toBe(false)
  expect(truth({ state: 'never', status: { level: 'error', word: 'poor' } }).find('.status').exists()).toBe(false)
})
