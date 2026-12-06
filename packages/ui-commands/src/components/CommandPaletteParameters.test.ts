// A provider's entries in the command palette (the parameters): offered once two characters are typed, below the commands, the
// starred ones first with a star; chosen with Enter or a click they run the provider's command with their arguments, and are
// remembered with them, so the next opening lists them first while they still exist.
import { afterEach, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises } from '@vue/test-utils'
import { type Fixture, fixture, mountWith } from '../testing/fixture'
import CommandPalette from './CommandPalette.vue'

let mounted: VueWrapper | undefined

/**
 * The palette on the test app, opened, with something typed.
 *
 * @param app the test app
 * @param text what to type
 * @returns the palette
 */
async function ask(app: Fixture, text: string): Promise<VueWrapper> {
  mounted ??= mountWith(CommandPalette, app)
  app.palette.show()
  await flushPromises()
  await mounted.get('#palette-input').setValue(text)
  await flushPromises()

  return mounted
}

const rows = (wrapper: VueWrapper) => wrapper.findAll('.palette-row[data-command="params.select"]')
const labels = (wrapper: VueWrapper) => wrapper.findAll('.palette-row .palette-label').map(label => label.text())

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  document.body.innerHTML = ''
})

it('lists the parameters that match, in their group, with the name as it is and their detail', async () => {
  const wrapper = await ask(fixture(), 'BATT')
  const found = rows(wrapper)

  expect(found.map(row => row.get('.palette-label').text())).toEqual(['BATT_CAPACITY', 'BATT_MONITOR'])
  expect(found[0]?.get('.palette-group').text()).toBe('Parameter')
  expect(found[0]?.get('.palette-detail').text()).toBe('About BATT_CAPACITY')
})

it('offers no parameter for one letter', async () => {
  expect(rows(await ask(fixture(), 'b'))).toHaveLength(0)
})

it('lists them below every command that matches', async () => {
  const wrapper = await ask(fixture(), 'rtl')

  expect(labels(wrapper)).toEqual(['Flight mode: RTL', 'RTL_ALT'])
})

it('puts a starred parameter first, with a star that a screen reader hears as "Favourite", and not the others', async () => {
  const wrapper = await ask(fixture({ starred: ['BATT_MONITOR'] }), 'BATT')
  const [first, second] = rows(wrapper)

  expect(first?.get('.palette-label').text().replaceAll(/\s+/gu, ' ')).toBe('BATT_MONITOR (Favourite)')
  expect(first?.find('svg.palette-star').attributes('aria-hidden')).toBe('true')
  expect(second?.find('.palette-star').exists()).toBe(false)
})

it('runs the provider\'s command with the parameter on Enter, and remembers it with its arguments', async () => {
  const app = fixture()
  const wrapper = await ask(app, 'FENCE')
  await wrapper.get('#palette-input').trigger('keydown', { key: 'Enter' })

  await vi.waitFor(() => expect(app.ctx.ran).toEqual([{ id: 'params.select', args: { name: 'FENCE_RADIUS' } }]))
  expect(app.host.recent.entries()).toEqual([{ id: 'params.select', args: { name: 'FENCE_RADIUS' } }])
  expect(wrapper.find('#palette-input').exists()).toBe(false)
})

it('lists a parameter that was used first on the next opening, with nothing typed', async () => {
  const app = fixture()
  const wrapper = await ask(app, 'RTL_A')
  await wrapper.get('.palette-row[data-command="params.select"]').trigger('click')
  await vi.waitFor(() => expect(app.ctx.ran).toHaveLength(1))
  await ask(app, '')

  expect(labels(wrapper)[0]).toBe('RTL_ALT')
})

it('skips a remembered parameter that no longer exists', async () => {
  const recent = JSON.stringify(['GONE', 'RTL_ALT'].map(name => ({ id: 'params.select', args: { name } })))
  const wrapper = await ask(fixture({ recent }), '')

  expect(labels(wrapper)[0]).toBe('RTL_ALT')
  expect(labels(wrapper)).not.toContain('GONE')
})

it('says "results" for the count, whether the rows are commands or parameters', async () => {
  const wrapper = await ask(fixture(), 'FENCE')

  await vi.waitFor(() => expect(wrapper.get('.palette-status').text()).toBe('1 result'))
})
