// Install Firmware in the app, over an in-memory backend.
import type { Requests } from '@flight-deck/contract'
import type { Handlers } from '@flight-deck/ipc'
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { optionsOf, pick } from '../testing/pick'
import { setup } from '../testing/workspace'

const BOARDS = [
  { platform: 'CubeOrange', vehicles: ['Copter', 'Plane'] },
  { platform: 'Pixhawk1', vehicles: ['Copter'] },
] as const

/** A server with two boards, of which one is plugged in. */
const SERVER: Partial<Handlers<Requests>> = {
  'firmware.catalog': () => ({
    ok: true, likely: ['Pixhawk1'], sure: 'Pixhawk1',
    boards: BOARDS.map(b => ({ platform: b.platform, vehicles: [...b.vehicles] })),
  }),
  'firmware.releases': ({ platform, vehicle }) => [
    { channel: 'stable', version: '4.6.3', official: true, url: `${platform}/${vehicle}/4.6.3` },
    { channel: 'beta', version: '4.7.0', official: false, url: `${platform}/${vehicle}/4.7.0` },
  ],
}

/**
 * The app on Install Firmware.
 *
 * @param overrides what the backend answers
 * @returns the app
 */
async function onPage(overrides: Partial<Handlers<Requests>> = SERVER) {
  const app = setup(overrides)
  await flushPromises()
  await app.wrapper.find('[data-command-button="nav.setup"]').trigger('click')
  await flushPromises()
  await app.wrapper.find('[data-nav-item="setup.install-firmware"]').trigger('click')
  await flushPromises()

  const press = async (command: string): Promise<void> => {
    await app.wrapper.find(`[data-page] [data-command-button="${command}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
  }
  const options = (id: string): Promise<string[]> => optionsOf(app.wrapper, `[data-testid="${id}"]`)

  return { ...app, press, options }
}

it('offers the board that is plugged in and its current version, and every board when asked', async () => {
  const { wrapper, press, options } = await onPage()
  expect(wrapper.find('[data-command-button="firmware.install"]').attributes('aria-disabled')).toBe('true')
  await press('firmware.find')
  expect(await options('firmware-board')).toEqual(['Pixhawk1'])
  expect(await options('firmware-version')).toEqual(['4.6.3 (current)', '4.7.0 beta'])
  expect(wrapper.find('[data-command-button="firmware.install"]').attributes('aria-disabled')).not.toBe('true')
  await wrapper.find('[data-page] input[type="checkbox"]').setValue(true)
  expect(await options('firmware-board')).toEqual(['CubeOrange', 'Pixhawk1'])
  await pick(wrapper, '[data-testid="firmware-board"]', /CubeOrange/u)
  await flushPromises()
  expect(await options('firmware-vehicle')).toEqual(['Copter', 'Plane'])
  expect(wrapper.find<HTMLInputElement>('[data-testid="firmware-version"] input').element.value).toContain('4.6.3')
})

it('asks before it installs', async () => {
  const { press, asked } = await onPage()
  await press('firmware.find')
  await press('firmware.install')
  expect(document.querySelector('.command-confirm')?.textContent).toContain('Install the firmware?')
  expect(asked).toEqual([])
})

it('shows how the writing goes, and that a failed one left the board without firmware', async () => {
  const { wrapper, server } = await onPage()
  server.emit('firmware.state', { phase: 'write', progress: 0.42, erased: true })
  await flushPromises()
  expect(wrapper.find('[data-testid="firmware-status"]').text()).toContain('42%')
  expect(wrapper.find('[data-command-button="firmware.cancel"]').attributes('aria-disabled')).toBe('true')
  server.emit('firmware.state', { phase: 'failed', progress: 0.42, erased: true, reasonKey: 'firmware.reason.closed' })
  await flushPromises()
  expect(wrapper.find('[data-testid="firmware-status"]').text())
    .toBe('The firmware was not installed. The flight controller was disconnected.')
  expect(wrapper.text()).toContain('has no working firmware now')
})

it('says when the server cannot be reached', async () => {
  const { wrapper, press } = await onPage({
    'firmware.catalog': () => ({ ok: false, reasonKey: 'firmware.reason.server', reasonParams: { why: 'offline' } }),
  })
  await press('firmware.find')
  expect(wrapper.find('[data-testid="firmware-server"]').text()).toContain('offline')
})

it('asks what there is once a kind of vehicle is chosen', async () => {
  const { wrapper, options } = await onPage()
  await wrapper.find('[data-page] [data-kind="Copter"]').trigger('click')
  await flushPromises()
  await flushPromises()
  expect(wrapper.find('[data-kind="Copter"]').attributes('aria-pressed')).toBe('true')
  expect(await options('firmware-version')).toEqual(['4.6.3 (current)', '4.7.0 beta'])
})
