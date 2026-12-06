// The forms sample: a PanelForm over made-up parameters, with a draft, a write the sample's vehicle reads back, and a parameter
// the vehicle sets itself.
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { i18n } from '../i18n'
import { answered, drafted, written } from './demoParams'
import FormsSample from './FormsSample.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

it('shows a field for each parameter, the read-only one off', () => {
  mounted = mount(FormsSample, { global: { plugins: [i18n] }, attachTo: document.body })

  expect(mounted.findAll('[data-param]').map(field => field.attributes('data-param')))
    .toEqual(['RTL_ALT', 'FS_THR_ENABLE', 'ARMING_CHECK', 'STAT_RUNTIME'])
  expect((mounted.get('[data-param="RTL_ALT"] input').element as HTMLInputElement).value).toBe('15')
  expect(mounted.get('[data-param="STAT_RUNTIME"] input').attributes('disabled')).toBeDefined()
})

it('makes a draft of a change, and writes it when Write is pressed', async () => {
  mounted = mount(FormsSample, { global: { plugins: [i18n] }, attachTo: document.body })
  const input = mounted.get('[data-param="RTL_ALT"] input')

  await input.setValue('20')
  await input.trigger('keydown', { key: 'Enter' })
  expect(mounted.get('[data-param="RTL_ALT"]').attributes('data-status')).toBe('draft')
  await mounted.get('button.form-button').trigger('click')

  expect(mounted.get('[data-param="RTL_ALT"]').attributes('data-status')).toBe('verified')
})

it('holds the facts as an app does: a draft over its basis, a write read back, a conflict answered', () => {
  const draft = drafted({ vehicle: 1, draft: null, basis: undefined, write: 'idle' }, 2)

  expect(draft).toEqual({ vehicle: 1, draft: 2, basis: 1, write: 'idle' })
  expect(written(draft)).toEqual({ vehicle: 2, draft: null, basis: undefined, write: 'verified' })
  expect(answered({ ...draft, vehicle: 3 }, true).basis).toBe(3)
  expect(answered(draft, false)).toMatchObject({ draft: null, basis: undefined })
})
