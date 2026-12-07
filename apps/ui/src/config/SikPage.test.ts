// The SiK radios' setup in the app, over an in-memory backend.
import type { SikResult } from '@flight-deck/contract'
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from '../commands/testing'
import { pick } from '../testing/pick'
import { setup } from '../testing/workspace'

/**
 * Two radios of which the far one is on another network.
 *
 * @returns them
 */
const radios = (): Extract<SikResult, { ok: true }> => ({
  ok: true, signal: 'L/R RSSI: 200/190',
  local: { version: 'SiK 2.2', settings: [{ id: 0, name: 'FORMAT', value: 25 }, { id: 3, name: 'NETID', value: 25 }] },
  remote: { version: 'SiK 2.0', settings: [{ id: 0, name: 'FORMAT', value: 25 }, { id: 3, name: 'NETID', value: 26 }] },
})

it('reads both radios and says which settings must be alike', async () => {
  const loads: unknown[] = []
  const { wrapper } = setup({
    'link.ports': () => [{ path: '/dev/radio' }],
    'sik.load': port => {
      loads.push(port)

      return radios()
    },
  })
  await flushPromises()
  await wrapper.find('[data-command-button="nav.setup"]').trigger('click')
  await flushPromises()
  await wrapper.find('[data-nav-item="setup.sik-radio"]').trigger('click')
  await flushPromises()
  await pick(wrapper, '[data-testid="tool-port"]', /\/dev\/radio/u)
  await wrapper.find('[data-page] [data-command-button="sik.load"]').trigger('click')
  await flushPromises()
  expect(loads).toEqual([{ path: '/dev/radio', baud: 57_600 }])
  expect(wrapper.find('[data-page]').text()).toContain('must be the same on both radios: NETID')
  await wrapper.find('[data-page] [data-command-button="sik.copy"]').trigger('click')
  await flushPromises()
  expect(wrapper.find('[data-page]').text()).not.toContain('must be the same')
})

it('writes only what differs from what was read, once confirmed, and never while armed', async () => {
  const ctx = testContext()
  const { sik } = ctx.tools
  const { registry, asked } = testRegistry(ctx)
  sik.port.value = { path: 'A', baud: 57_600 }
  sik.radios.value = radios()
  expect(await registry.invoke('sik.save')).toMatchObject({ status: 'disabled' })
  sik.type('local', 3, 26)
  sik.type('local', 3, 25)
  sik.type('remote', 3, 25)
  connectTo(ctx, heard(true))
  expect(await registry.invoke('sik.save')).toMatchObject({ status: 'disabled' })
  connectTo(ctx, heard(false))
  await registry.invoke('sik.save')
  expect(asked).toHaveLength(1)
  expect(ctx.calls).toEqual([{ name: 'sik.save', param: { path: 'A', baud: 57_600, local: {}, remote: { 3: 25 } } }])
  expect(sik.radios.value).toBeNull()
})

it('keeps what was typed when the radios refuse it', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.tools.sik.radios.value = radios()
  ctx.tools.sik.type('local', 3, 999)
  ctx.outcome.value = { ok: false, reasonKey: 'sik.reason.refused', reasonParams: { command: 'ATS3=999' } }
  await registry.invoke('sik.save')
  expect(ctx.tools.sik.typed.value.local).toEqual({ 3: 999 })
  expect(ctx.pushed).toHaveLength(1)
})

it("keeps a radio's settings in a file, and takes them from one", async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.tools.sik.radios.value = radios()
  await registry.invoke('sik.fileSave', { end: 'local' })
  expect(ctx.saved).toEqual([{ name: 'radio-local.txt', text: 'S0:FORMAT=25\nS3:NETID=25\n' }])
  ctx.chosenFile.value = 'S0:FORMAT=1\nS3:NETID=77\nS99:OTHER=1\n'
  await registry.invoke('sik.fileLoad', { end: 'remote' })
  expect(ctx.tools.sik.typed.value).toEqual({ local: {}, remote: { 3: 77 } })
})
