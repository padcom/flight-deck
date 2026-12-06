// The command palette: opened by its command's key (Ctrl+P), its rows and their order from `paletteRows`, filtered by what is
// typed, run through the registry with each row's arguments (and noted in the recent list), and reachable by keyboard and
// screen reader.
import { afterEach, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises } from '@vue/test-utils'
import { ENABLED } from '@flight-deck/commands'
import { type Fixture, fixture, mountWith } from '../testing/fixture'
import CommandPalette from './CommandPalette.vue'

let mounted: VueWrapper | undefined

/**
 * The palette on the test app, with the keys listened for, and a button outside it that has the focus.
 *
 * @param app the test app
 * @param scopes the active scopes
 * @returns the mounted root
 */
function paletteOn(app: Fixture = fixture(), scopes: string[] = []): VueWrapper {
  const opener = document.createElement('button')
  opener.id = 'opener'
  document.body.append(opener)
  opener.focus()
  mounted = mountWith(CommandPalette, app, { scopes: () => scopes })

  return mounted
}

/**
 * A key press on the page, as the browser sends it.
 *
 * @param init what the event has
 * @param target where it is pressed
 * @returns the event, so that a test can ask if its default was prevented
 */
function press(init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)

  return event
}

const ctrlP = (init: KeyboardEventInit = {}) => press({ key: 'p', ctrlKey: true, ...init })

/**
 * The palette on the test app, opened.
 *
 * @param app the test app
 * @returns the mounted root
 */
async function opened(app: Fixture = fixture()): Promise<VueWrapper> {
  const wrapper = paletteOn(app)
  app.palette.show()
  await flushPromises()

  return wrapper
}

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
})

const labels = (wrapper: VueWrapper) => wrapper.findAll('.palette-row .palette-label').map(label => label.text())
const active = (wrapper: VueWrapper) => wrapper.get('.palette-row.active').attributes('data-key')

/**
 * Types into the palette's input.
 *
 * @param wrapper the palette
 * @param text what to type
 */
async function type(wrapper: VueWrapper, text: string): Promise<void> {
  await wrapper.get('#palette-input').setValue(text)
}

/** Every listed row with no query, none used: by weight, then by label (the dangerous Disarm weighs most). */
const ALL = [
  'Disarm the vehicle',
  'Switch to Parameters',
  'Switch to Plan',
  'Switch to Logs',
  'Flight mode: AUTO',
  'Flight mode: LOITER',
  'Flight mode: RTL',
  'Open settings',
  'Reboot flight controller',
]

it('is shut until it is asked for, and opens on Ctrl+P, which it prevents (Chromium would print)', async () => {
  const wrapper = paletteOn()
  expect(wrapper.find('#palette-input').exists()).toBe(false)

  const event = ctrlP()
  await flushPromises()

  expect(event.defaultPrevented).toBe(true)
  expect(wrapper.find('#palette-input').exists()).toBe(true)
  expect(document.activeElement?.id).toBe('palette-input')
})

it('closes on Ctrl+P again, ignores a held key (repeat), and prevents the default every time', async () => {
  const wrapper = paletteOn()
  ctrlP()
  await flushPromises()
  const held = ctrlP({ repeat: true })
  await flushPromises()

  expect(held.defaultPrevented).toBe(true)
  expect(wrapper.find('#palette-input').exists()).toBe(true)
  ctrlP()
  await flushPromises()

  expect(wrapper.find('#palette-input').exists()).toBe(false)
})

it('does not open on P alone, nor on Ctrl+Shift+P, and not over another dialog', async () => {
  const app = fixture()
  paletteOn(app)
  press({ key: 'p' })
  ctrlP({ shiftKey: true })
  await flushPromises()
  expect(app.palette.open.value).toBe(false)

  const other = document.createElement('dialog')
  other.setAttribute('open', '')
  document.body.append(other)
  ctrlP()
  await flushPromises()

  expect(app.palette.open.value).toBe(false)
})

it('lists every listed row by weight, then by label, with its group, when none was used lately', async () => {
  const wrapper = await opened()

  expect(labels(wrapper)).toEqual(ALL)
  expect(wrapper.findAll('.palette-row .palette-group').map(group => group.text()).slice(0, 3))
    .toEqual(['Vehicle', 'Navigate', 'Navigate'])
  // (one row per flight mode: the command's entries, with their arguments)
  expect(wrapper.findAll('[data-command="vehicle.mode"]')).toHaveLength(3)
})

it('shows each row\'s keys, with fixed arguments too, and the icon of its command', async () => {
  const wrapper = await opened()
  const key = (label: string) => wrapper.findAll('.palette-row')
    .find(row => row.get('.palette-label').text() === label)?.get('.palette-key').text()

  expect(key('Open settings')).toBe('Ctrl+,')
  expect(key('Flight mode: LOITER')).toBe('Ctrl+Alt+L')
  expect(key('Flight mode: RTL')).toBe('')
  expect(wrapper.find('[data-command="go.logs"] .palette-icon svg').exists()).toBe(true)
})

it('shows Mod as Meta on a Mac', async () => {
  const app = fixture()
  app.host = { ...app.host, mac: true }
  const wrapper = await opened(app)

  expect(wrapper.get('[data-command="app.settings"] .palette-key').text()).toBe('Meta+,')
})

it('lists the row that was run last first, with its arguments, and remembers it for the next opening', async () => {
  const app = fixture()
  const wrapper = await opened(app)
  await wrapper.get('[data-command="go.logs"]').trigger('click')
  await vi.waitFor(() => expect(app.ctx.path.value).toBe('/logs'))
  app.palette.show()
  await flushPromises()
  await type(wrapper, 'loiter')
  await wrapper.get('#palette-input').trigger('keydown', { key: 'Enter' })
  await vi.waitFor(() => expect(app.ctx.ran.at(-1)).toEqual({ id: 'vehicle.mode', args: { mode: 'LOITER' } }))
  app.palette.show()
  await flushPromises()

  expect(labels(wrapper).slice(0, 3)).toEqual(['Flight mode: LOITER', 'Switch to Logs', 'Disarm the vehicle'])
  expect(wrapper.findAll('.palette-row').slice(0, 2).map(row => row.attributes('data-key')))
    .toEqual(['vehicle.mode [["mode","LOITER"]]', 'go.logs []'])
})

it('never promotes a dangerous command that was run', async () => {
  const app = fixture()
  const wrapper = await opened(app)
  await wrapper.get('[data-command="vehicle.disarm"]').trigger('click')
  await vi.waitFor(() => expect(app.ctx.ran.map(run => run.id)).toEqual(['vehicle.disarm']))
  app.palette.show()
  await flushPromises()

  expect(app.host.recent.entries()).toEqual([])
  expect(labels(wrapper)).toEqual(ALL)
})

it('filters by what is typed, a keyword too, and says so when nothing matches', async () => {
  const wrapper = await opened()
  await type(wrapper, 'switch')
  expect(labels(wrapper)).toEqual(['Switch to Parameters', 'Switch to Plan', 'Switch to Logs'])

  await type(wrapper, 'preferences')
  expect(labels(wrapper)).toEqual(['Open settings'])

  await type(wrapper, 'xyz')
  expect(labels(wrapper)).toEqual([])
  expect(wrapper.get('.palette-empty').text()).toBe('Nothing matches “xyz”.')
})

it('runs the selected row on Enter through invoke with its arguments, closed first', async () => {
  const app = fixture()
  const invoke = vi.spyOn(app.host.registry, 'invoke')
  const wrapper = await opened(app)
  await type(wrapper, 'flight mode rtl')
  await wrapper.get('#palette-input').trigger('keydown', { key: 'Enter' })
  await flushPromises()

  expect(wrapper.find('#palette-input').exists()).toBe(false)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('vehicle.mode', { mode: 'RTL' }))
})

it('runs a row on a click', async () => {
  const app = fixture()
  const wrapper = await opened(app)
  await wrapper.get('[data-command="go.parameters"]').trigger('click')

  await vi.waitFor(() => expect(app.ctx.path.value).toBe('/parameters'))
  expect(wrapper.find('#palette-input').exists()).toBe(false)
})

/**
 * Presses keys in the palette's input one after the other.
 *
 * @param wrapper the palette
 * @param keys the keys
 * @returns the selected row's key after each
 */
async function pressed(wrapper: VueWrapper, keys: string[]): Promise<(string | undefined)[]> {
  const seen: (string | undefined)[] = []
  await keys.reduce(async (before, key) => {
    await before
    await wrapper.get('#palette-input').trigger('keydown', { key })
    seen.push(active(wrapper))
  }, Promise.resolve())

  return seen
}

it('moves the selection with the arrows (round the ends), the pages, and Home and End while the query is empty', async () => {
  const wrapper = await opened()
  expect(active(wrapper)).toBe('vehicle.disarm []')

  const seen = await pressed(wrapper, ['ArrowUp', 'ArrowDown', 'ArrowDown', 'End', 'Home', 'PageDown', 'PageDown', 'PageUp'])

  expect(seen).toEqual([
    'vehicle.reboot []',
    'vehicle.disarm []',
    'go.parameters []',
    'vehicle.reboot []',
    'vehicle.disarm []',
    'vehicle.reboot []',
    'vehicle.reboot []',
    'vehicle.disarm []',
  ])
  expect(wrapper.get('#palette-input').attributes('aria-activedescendant')).toBe('palette-option-0')
})

it('leaves Home and End to the caret once there is text, and selects the first row of a new query', async () => {
  const wrapper = await opened()
  const input = wrapper.get('#palette-input')
  await input.trigger('keydown', { key: 'ArrowDown' })
  await type(wrapper, 'switch')
  const end = new KeyboardEvent('keydown', { key: 'End', cancelable: true, bubbles: true })
  input.element.dispatchEvent(end)

  expect(end.defaultPrevented).toBe(false)
  expect(active(wrapper)).toBe('go.parameters []')
})

it('leaves keys with a modifier to the page (the commands\' keys still work from the input)', async () => {
  const app = fixture()
  const wrapper = await opened(app)
  const input = wrapper.get('#palette-input').element
  const down = press({ key: 'ArrowDown', ctrlKey: true }, input)

  expect(down.defaultPrevented).toBe(false)
  expect(active(wrapper)).toBe('vehicle.disarm []')
  press({ key: 'p', ctrlKey: true }, input)
  await flushPromises()

  expect(app.palette.open.value).toBe(false)
})

it('closes on Escape and gives the focus back to what had it', async () => {
  const wrapper = await opened()
  wrapper.get('dialog').element.dispatchEvent(new Event('cancel', { cancelable: true }))
  await flushPromises()

  expect(wrapper.find('#palette-input').exists()).toBe(false)
  await vi.waitFor(() => expect(document.activeElement?.id).toBe('opener'))
})

it('is a combobox over a listbox, in a modal dialog named "Command palette"', async () => {
  const wrapper = await opened()
  const input = wrapper.get('#palette-input')
  const dialog = wrapper.get('dialog')

  expect(dialog.attributes('aria-modal')).toBe('true')
  expect(wrapper.get(`#${dialog.attributes('aria-labelledby')}`).text()).toBe('Command palette')
  expect(input.attributes()).toMatchObject({ 'role': 'combobox', 'aria-expanded': 'true', 'aria-autocomplete': 'list' })
  expect(input.attributes('aria-controls')).toBe('palette-list')
  expect(wrapper.get('#palette-list').attributes('role')).toBe('listbox')
  const selected = wrapper.findAll('[role="option"]').map(row => row.attributes('aria-selected'))

  expect(selected.filter(state => state === 'true')).toHaveLength(1)
  expect(selected.filter(state => state === 'false')).toHaveLength(ALL.length - 1)
})

it('does not describe the dialog by the whole list, which a screen reader would read out on opening', async () => {
  const wrapper = await opened()

  expect(wrapper.get('dialog').attributes('aria-describedby')).toBeUndefined()
})

it('says how many rows there are, a moment after the query changes (not on every key), and when none match', async () => {
  vi.useFakeTimers()
  const wrapper = await opened()
  const status = () => wrapper.get('.palette-status').text()

  // The region is there at once, and empty: what is put in it a moment later is spoken (a region made full is not).
  expect(status()).toBe('')
  await vi.advanceTimersByTimeAsync(200)
  expect(status()).toBe(`${ALL.length} results`)
  await type(wrapper, 'settings')
  expect(status()).toBe('')
  await vi.advanceTimersByTimeAsync(500)

  expect(status()).toBe('1 result')
  await type(wrapper, 'xyz')
  await vi.advanceTimersByTimeAsync(500)

  expect(status()).toBe('Nothing matches “xyz”.')
})

it('keeps a row that may not run in the list, dimmed, with its reason; Enter does not run it and says why', async () => {
  const app = fixture()
  const wrapper = await opened(app)
  await type(wrapper, 'reboot')
  const row = wrapper.get('[data-command="vehicle.reboot"]')

  expect(row.attributes('aria-disabled')).toBe('true')
  expect(row.classes()).toContain('disabled')
  expect(row.get('.palette-reason').text()).toBe('Connect to a vehicle first.')
  expect(row.attributes('aria-describedby')).toBe(row.get('.palette-reason').attributes('id'))
  await wrapper.get('#palette-input').trigger('keydown', { key: 'Enter' })
  await flushPromises()

  expect(app.ctx.ran).toEqual([])
  expect(wrapper.find('#palette-input').exists()).toBe(true)
  await vi.waitFor(() => expect(wrapper.get('.palette-status').text()).toBe('Connect to a vehicle first.'))
  // Asked again, the same reason is spoken again: the region is emptied first, and filled a moment later.
  await wrapper.get('#palette-input').trigger('keydown', { key: 'Enter' })

  expect(wrapper.get('.palette-status').text()).toBe('')
  await vi.waitFor(() => expect(wrapper.get('.palette-status').text()).toBe('Connect to a vehicle first.'))
})

it('starts afresh on every opening: no old query, the first row selected, the count said again', async () => {
  vi.useFakeTimers()
  const app = fixture()
  const wrapper = await opened(app)
  await wrapper.get('#palette-input').trigger('keydown', { key: 'ArrowDown' })
  await type(wrapper, 'switch')
  await vi.advanceTimersByTimeAsync(500)
  wrapper.get('dialog').element.dispatchEvent(new Event('cancel', { cancelable: true }))
  await flushPromises()
  app.palette.show()
  await flushPromises()

  expect((wrapper.get('#palette-input').element as HTMLInputElement).value).toBe('')
  expect(active(wrapper)).toBe('vehicle.disarm []')
  expect(wrapper.get('.palette-status').text()).toBe('')
  await vi.advanceTimersByTimeAsync(200)

  expect(wrapper.get('.palette-status').text()).toBe(`${ALL.length} results`)
})

it('selects the first row that may run, not a disabled one at the top', async () => {
  const app = fixture()
  app.host.registry.register({
    id: 'test.blocked', labelKey: 'reboot', groupKey: 'group.vehicle', weight: 100,
    isEnabled: () => ({ enabled: false, reasonKey: 'reason.busy', reasonParams: { what: 'the download' } }),
    run: () => undefined,
  })
  const wrapper = await opened(app)

  expect(wrapper.findAll('.palette-row').at(0)?.attributes('data-command')).toBe('test.blocked')
  expect(wrapper.get('[data-command="test.blocked"] .palette-reason').text()).toBe('Wait for the download to finish.')
  expect(active(wrapper)).toBe('vehicle.disarm []')
})

it('follows a mouse that moves, but not the scroll of a pointer at rest or a key that just moved it', async () => {
  const wrapper = await opened()
  const over = (command: string, x: number, y: number) => wrapper.get(`[data-command="${command}"]`)
    .trigger('mousemove', { clientX: x, clientY: y })
  await over('go.plan', 10, 10)
  expect(active(wrapper)).toBe('go.plan []')

  // The same place again: the scroll that a key caused, with the pointer at rest.
  await over('go.logs', 10, 10)
  expect(active(wrapper)).toBe('go.plan []')
  // A key has just moved the selection: a movement now is not the user's.
  await wrapper.get('#palette-input').trigger('keydown', { key: 'ArrowDown' })
  await over('app.settings', 30, 30)

  expect(active(wrapper)).toBe('go.logs []')
})

it('runs a command bound to a key with its fixed arguments, and leaves a key that types to a text field', async () => {
  const app = fixture()
  app.host.registry.register({
    id: 'test.plain', labelKey: 'settings', groupKey: 'group.app', keys: [{ chord: 'G' }],
    isEnabled: () => ENABLED, run: ctx => ctx.ran.push({ id: 'test.plain', args: {} }),
  })
  app.bindings.value = [...app.bindings.value, { id: 'test.plain', args: {}, chord: 'G', scope: 'global' }]
  paletteOn(app)
  const field = document.createElement('input')
  document.body.append(field)

  expect(press({ key: 'g' }, field).defaultPrevented).toBe(false)
  press({ key: 'l', ctrlKey: true, altKey: true }, field)
  press({ key: 'g' })
  await flushPromises()

  expect(app.ctx.ran).toEqual([{ id: 'vehicle.mode', args: { mode: 'LOITER' } }, { id: 'test.plain', args: {} }])
})

it('runs the binding of the most specific active scope', async () => {
  const app = fixture()
  app.bindings.value = [...app.bindings.value, { id: 'go.logs', args: {}, chord: 'Ctrl+,', scope: 'plan' }]
  paletteOn(app, ['plan'])
  press({ key: ',', ctrlKey: true })
  await flushPromises()

  expect(app.ctx.ran.map(run => run.id)).toEqual(['go.logs'])
})
