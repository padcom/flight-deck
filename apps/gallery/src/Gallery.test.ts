import { afterEach, expect, it } from 'vitest'
import { type VueWrapper, mount } from '@vue/test-utils'
import { ICONS } from '@flight-deck/design'
import Gallery from './Gallery.vue'
import { i18n } from './i18n'
import { createGalleryRouter } from './router'

let mounted: VueWrapper | undefined

/**
 * The gallery, in the document, with the translations and the router the page gives it.
 *
 * @returns the wrapper
 */
async function gallery(): Promise<VueWrapper> {
  const router = createGalleryRouter()
  await router.push('/')
  mounted = mount(Gallery, { global: { plugins: [i18n, router] }, attachTo: document.body })

  return mounted
}

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const CONTROLS = [
  '.kit-button',
  '.kit-input',
  '.enum-field.plain',
  '.kit-check',
  '.kit-toggle',
  '.kit-badge',
  '.kit-segmented',
  '.kit-drop-panel',
  '.kit-tabs',
  '.kit-split',
  '.kit-section-nav',
  '.enum-field',
  '.pane',
  '.page-split',
  '.kit-hold',
  '.kit-second',
  '.kit-tick',
  '.kit-toasts',
  '.kit-panel',
  '.kit-banner',
  '.kit-progress',
  '.kit-empty',
  '.kit-stat',
]

it('shows every control of the kit', async () => {
  const page = await gallery()

  for (const selector of CONTROLS) {
    expect(page.find(selector).exists(), selector).toBe(true)
  }
})

it('shows each control in the states it has: normal, primary, invalid and disabled', async () => {
  const page = await gallery()

  expect(page.find('.kit-button.primary').exists()).toBe(true)
  expect(page.findAll('.kit-button:disabled').length).toBeGreaterThanOrEqual(2)
  expect(page.find('.kit-input.invalid').attributes('aria-invalid')).toBe('true')
  expect(page.findAll('.kit-badge').map(badge => badge.classes()[1])).toEqual(['neutral', 'info', 'ok', 'warn', 'error'])
  // (a switch and a switch with a long label, each disabled: the long one wraps in a narrow column and keeps its track)
  expect(page.findAll('.kit-toggle:disabled').length).toBe(2)
  expect(page.find('#gallery-toggle-long').text()).toContain('wraps over several lines')
})

it('says in words why the invalid field is invalid, and links the two', async () => {
  const page = await gallery()
  const why = page.find('#gallery-why')

  expect(page.find('.kit-input.invalid').attributes('aria-describedby')).toBe('gallery-why')
  expect(why.text()).toContain('not valid')
})

it('shows every icon, with its name', async () => {
  const page = await gallery()
  const names = page.findAll('.icons li code').map(code => code.text())

  expect(names).toEqual(Object.keys(ICONS))
  expect(page.findAll('.icons svg.icon').length).toBe(names.length)
})

it('shows every colour token', async () => {
  const swatches = (await gallery()).findAll('.swatch').map(swatch => swatch.attributes('data-token'))

  expect(swatches).toContain('--color-bg')
  expect(swatches).toContain('--color-border-strong')
  expect(swatches.length).toBeGreaterThanOrEqual(11)
})

it('shows the colours the boards wrote as literals, every size of the type scale, and the hatch', async () => {
  const page = await gallery()
  const swatches = page.findAll('.swatch').map(swatch => swatch.attributes('data-token'))

  expect(swatches).toEqual(expect.arrayContaining(['--color-text-dim', '--color-on-warn', '--color-on-error', '--color-map']))
  expect(page.findAll('.specimen').map(row => row.attributes('data-size'))).toContain('--font-size-hero')
  expect(page.findAll('.specimen')).toHaveLength(11)
  expect(page.find('.hatch-sample').exists()).toBe(true)
})

it('shows the kit\'s own words from the kit\'s messages: a value with no name in the enum field', async () => {
  const page = await gallery()

  expect(page.findAll('.enum-badge').map(badge => badge.text())).toContain('no name')
})

it('marks the section that is shown in the section navigation', async () => {
  const page = await gallery()

  expect(page.findAll('.kit-section-nav a[aria-current="page"]').map(link => link.text())).toEqual(['First section'])
})
