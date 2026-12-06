// The file buttons: save as a parameter file or a snapshot (the text is said, the app writes it), load, compare.
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { PARAMS } from '../../testing/params'
import { withI18n } from '../../testing/testing'
import SnapshotToolbar from './SnapshotToolbar.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
})

/**
 * The toolbar, its panel open.
 *
 * @param props what it is given
 * @returns the wrapper
 */
async function toolbar(props: Record<string, unknown> = {}): Promise<VueWrapper> {
  mounted = mount(SnapshotToolbar, { ...withI18n, props: { params: PARAMS, ...props }, attachTo: document.body })
  await mounted.get('.trigger').trigger('click')

  return mounted
}

it('says a parameter file to save, with a name and its text, and a snapshot', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-06T10:00:00Z') })
  const wrapper = await toolbar({ vehicle: { sysid: 3, compid: 1, type: 'QUADROTOR', autopilot: 'ARDUPILOTMEGA' } })

  await wrapper.get('button.save-file').trigger('click')
  await wrapper.get('.trigger').trigger('click')
  await wrapper.get('button.save-snapshot').trigger('click')
  const [[file], [snapshot]] = wrapper.emitted('save') as [[{ name: string, format: string, text: string }], [{ name: string }]]

  expect([file.name, file.format]).toEqual(['parameters-2026-12-06.param', 'param'])
  expect(file.text.split('\n').slice(0, 2)).toEqual([
    '# Parameters of QUADROTOR (ARDUPILOTMEGA), vehicle 3, saved by Flight Deck on 2026-12-06T10:00:00.000Z',
    'ARMING_CHECK,1',
  ])
  expect(snapshot.name).toBe('parameters-2026-12-06.json')
})

it('saves in the format asked for', async () => {
  const wrapper = await toolbar({ format: 'qgc' })

  await wrapper.get('button.save-file').trigger('click')

  expect((wrapper.emitted('save')?.[0]?.[0] as { name: string }).name).toMatch(/\.params$/u)
})

it('asks the app to load a file, and to compare with one or with the defaults', async () => {
  const wrapper = await toolbar({ defaultsAvailable: true })

  await wrapper.get('button.load-file').trigger('click')
  await wrapper.get('.trigger').trigger('click')
  await wrapper.get('button.compare-file').trigger('click')
  await wrapper.get('.trigger').trigger('click')
  await wrapper.get('button.compare-defaults').trigger('click')

  expect([wrapper.emitted('load'), wrapper.emitted('compare'), wrapper.emitted('compareDefaults')]).toEqual([[[]], [[]], [[]]])
})

it('saves and compares nothing without parameters, and the defaults only when they are known', async () => {
  const wrapper = await toolbar({ params: [] })

  expect(wrapper.get('button.save-file').attributes('disabled')).toBeDefined()
  expect(wrapper.get('button.compare-file').attributes('disabled')).toBeDefined()
  expect(wrapper.get('button.load-file').attributes('disabled')).toBeUndefined()
  await wrapper.setProps({ params: PARAMS })
  expect(wrapper.get('button.compare-defaults').attributes('disabled')).toBeDefined()
})
