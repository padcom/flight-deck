// The arming helper, in the app: why the vehicle does not arm, the page that puts it right, and the way back.
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { flying, setup } from '../testing/workspace'

it('says why the vehicle does not arm, and goes to the page that puts it right', async () => {
  const { wrapper, server } = setup()
  await flushPromises()
  const { state, ...update } = flying()
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', {
    ...update, state: { ...state, values: { prearmReady: 0 }, heartbeat: { ...state.heartbeat!, armed: false } },
  })
  server.emit('vehicle.message', { system: 1, at: Date.now(), severity: 2, text: 'PreArm: Compass not calibrated' })
  await flushPromises()
  await wrapper.find('[data-command-button="arming.show"]').trigger('click')
  await flushPromises()
  const reason = wrapper.find('[data-reason="compass"]')
  expect(reason.text()).toContain('The compass has to be calibrated.')
  await reason.find('[data-command-button="arming.fix"]').trigger('click')
  await flushPromises()
  await vi.waitUntil(() => wrapper.find('[data-testid="arming-banner"]').exists(), 5000)
  expect(wrapper.find('[data-testid="arming-banner"]').text()).toContain('Compass not calibrated')
  await wrapper.find('[data-testid="arming-banner"] [data-command-button="arming.leave"]').trigger('click')
  expect(wrapper.find('[data-testid="arming-banner"]').exists()).toBe(false)
})
