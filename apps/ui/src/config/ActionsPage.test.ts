// The Actions tab's page, in the app: the gear on the tab's bar opens it; an action is chosen from the commands, given fixed
// values and a name in its dialog, and the tab has its button.
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { setup } from '../testing/workspace'

/**
 * An element of the page, wherever a dialog put it.
 *
 * @param selector what it is
 * @returns it
 */
const find = (selector: string) => new DOMWrapper(document.body).find(selector)

it('opens from the Actions tab, and adds an action with fixed values and its own name', async () => {
  const { wrapper } = setup()
  await flushPromises()
  await wrapper.find('[data-dock-tab="actions"]').trigger('pointerdown')
  await flushPromises()
  await wrapper.find('[data-command-button="actions.configure"]').trigger('click')
  await vi.waitUntil(() => find('[data-screen="ActionsLayout"]').exists(), 5000)
  await find('[data-action-group="arming"] [data-testid="action-add"]').trigger('click')
  await find('.action-picker input').setValue('altitude')
  await find('[data-action="vehicle.altitude.ask{}"]').trigger('click')
  await flushPromises()
  await find('input[data-testid="action-ask"]').setValue(false)
  await flushPromises()
  await find('.action-editor [data-arg="alt"] input').setValue('50')
  await find('[data-testid="action-name"]').setValue('Up to 50')
  await find('.action-editor form').trigger('submit')
  await flushPromises()
  expect(find('.action-editor').exists()).toBe(false)
  expect(find('[data-action-group="arming"] [data-action="vehicle.altitude"]').text()).toContain('Up to 50')
  expect(JSON.parse(localStorage.getItem('flight-deck:actions')!)[0].items.at(-1))
    .toEqual({ command: 'vehicle.altitude', args: { alt: 50 }, label: 'Up to 50' })
  wrapper.unmount()
})
