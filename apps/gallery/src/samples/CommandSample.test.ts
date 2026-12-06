// The command parts' samples: CommandButton in its looks and icon positions, disabled with its reason, as links, and the
// palette, on the demo registry.
import { afterEach, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { i18n } from '../i18n'
import { createGalleryRouter } from '../router'
import CommandSample from './CommandSample.vue'

let mounted: VueWrapper | undefined

// jsdom has no modal `<dialog>` (the palette is one): these stand-ins open and close it, and close() fires `close`.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.open = true
}

HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.open = false
  this.dispatchEvent(new Event('close'))
}

/**
 * The samples, in the document, with the gallery's translations and router.
 *
 * @returns the wrapper
 */
async function sample(): Promise<VueWrapper> {
  const router = createGalleryRouter()
  await router.push('/')
  mounted = mount(CommandSample, { global: { plugins: [i18n, router] }, attachTo: document.body })

  return mounted
}

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  document.body.innerHTML = ''
})

it('shows a command button in each look and with the icon in each place', async () => {
  const page = await sample()
  const classes = page.findAll('.command-button').map(button => button.classes())

  for (const look of ['primary', 'flight']) {
    expect(classes.some(names => names.includes(look)), look).toBe(true)
  }

  for (const position of ['top', 'left', 'right', 'bottom', 'none']) {
    expect(classes.some(names => names.includes(`icon-${position}`)), position).toBe(true)
  }
  expect(page.find('.command-button.icon-only').attributes('title')).toMatch(/^Save \((?:Ctrl|Meta)\+S\)$/u)
})

it('shows the reboot disabled with its reason until the demo vehicle is connected', async () => {
  const page = await sample()
  const reboot = () => page.get('[data-command-button="demo.reboot"].flight')
  const reason = reboot().attributes('aria-describedby') as string

  expect(reboot().attributes('aria-disabled')).toBe('true')
  expect(page.get(`#${reason}`).text()).toBe('Connect the demo vehicle first.')
  await page.get('[data-command-button="demo.connect"]').trigger('click')
  await flushPromises()

  expect(reboot().attributes('aria-disabled')).toBeUndefined()
})

it('shows links to the sample pages, the current one marked, and goes to the other', async () => {
  const page = await sample()
  const second = page.get('[data-command-button="demo.go.second"]')

  expect(page.get('[data-command-button="demo.go.first"]').attributes('aria-current')).toBe('page')
  expect(second.attributes('href')).toBe('/second')
  await second.trigger('click')

  await vi.waitFor(() => expect(page.get('.command-demo-said').text()).toContain('Go to the second page'))
})

it('opens the palette from its button, and runs a row', async () => {
  const page = await sample()
  await page.get('[data-command-button="demo.palette"]').trigger('click')
  await flushPromises()

  expect(page.findAll('.palette-row').length).toBeGreaterThan(5)
  await page.get('#palette-input').setValue('batt')
  await page.get('#palette-input').trigger('keydown', { key: 'Enter' })

  await vi.waitFor(() => expect(page.get('.command-demo-said').text()).toBe('Ran Show a parameter {"name":"BATT_CAPACITY"}'))
})
