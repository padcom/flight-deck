// CommandButton: a button that is a command. Its words, its icon, whether it is current and whether it may be pressed come from
// the command; a press runs it through the registry; how it looks (the look) and where the icon is (the position) are two props
// that change nothing of what it says or does.
import { afterEach, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises } from '@vue/test-utils'
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { useToasts } from '@flight-deck/design'
import { type Ref, ref } from 'vue'
import { type Ctx, type Fixture, fixture, mountWith } from '../testing/fixture'
import CommandButton from './CommandButton.vue'

const mounted: VueWrapper[] = []

/**
 * A command button, in the document, on the test app.
 *
 * @param props what it is given
 * @param app the test app
 * @returns the button
 */
function buttonFor(props: Record<string, unknown>, app: Fixture = fixture()): VueWrapper {
  const wrapper = mountWith(CommandButton, app, { props })
  mounted.push(wrapper)

  return wrapper
}

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  document.body.innerHTML = ''
  useToasts().visible.value.forEach(toast => useToasts().dismiss(toast.key))
  vi.restoreAllMocks()
})

/** A command that may not run, for the disabled button. */
const BLOCKED: Command<unknown> = {
  id: 'test.blocked',
  labelKey: 'reboot',
  groupKey: 'group.vehicle',
  icon: 'refresh',
  isEnabled: () => disabled('reason.notConnected'),
  run: () => undefined,
}

/** A command that may run and has no icon. */
const NO_ICON: Command<unknown> = {
  id: 'test.no-icon',
  labelKey: 'reboot',
  groupKey: 'group.vehicle',
  isEnabled: () => ENABLED,
  run: () => undefined,
}

it('is a link with the route, the command\'s button words and its icon, for a command that leads somewhere', () => {
  const wrapper = buttonFor({ command: 'go.parameters' })

  expect(wrapper.element.tagName).toBe('A')
  expect(wrapper.text()).toBe('Parameters')
  expect(wrapper.attributes('href')).toBe('/parameters')
  expect(wrapper.find('svg[aria-hidden="true"]').exists()).toBe(true)
})

it('shows the address the host makes of the route (the router\'s base)', () => {
  const app = fixture()
  app.host = { ...app.host, hrefOf: route => `#${route}` }

  expect(buttonFor({ command: 'go.parameters' }, app).attributes('href')).toBe('#/parameters')
})

it('marks the command that is current with aria-current, and no other', () => {
  expect(buttonFor({ command: 'go.plan' }).attributes('aria-current')).toBe('page')
  expect(buttonFor({ command: 'go.logs' }).attributes('aria-current')).toBeUndefined()
})

it('takes the command itself as well as its id, and draws nothing for an id that is none', () => {
  expect(buttonFor({ command: BLOCKED }).get('.command-button-label').text()).toBe('Reboot flight controller')
  expect(buttonFor({ command: 'no.such.command' }).html()).toBe('<!--v-if-->')
})

it('says its keys in the tooltip, and the words with them when only the icon is seen', () => {
  expect(buttonFor({ command: 'app.settings' }).attributes('title')).toBe('(Ctrl+,)')
  expect(buttonFor({ command: 'go.logs' }).attributes('title')).toBeUndefined()

  const app = fixture()
  app.bindings.value = [{ id: 'go.logs', args: {}, chord: 'Mod+L', scope: 'global' }]
  app.host = { ...app.host, mac: true }

  expect(buttonFor({ command: 'go.logs', iconOnly: true }, app).attributes('title')).toBe('Logs (Meta+L)')
})

it('runs the command through the registry with no arguments, and does not follow the link itself', async () => {
  const app = fixture()
  const invoke = vi.spyOn(app.host.registry, 'invoke')
  const wrapper = buttonFor({ command: 'go.logs' }, app)
  const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  wrapper.element.dispatchEvent(click)
  await flushPromises()

  expect(click.defaultPrevented).toBe(true)
  expect(invoke).toHaveBeenCalledWith('go.logs', {})
  expect(app.ctx.path.value).toBe('/logs')
})

it('notes a command that ran in the recent list', async () => {
  const app = fixture()
  await buttonFor({ command: 'go.logs' }, app).trigger('click')
  await flushPromises()

  expect(app.host.recent.entries()).toEqual([{ id: 'go.logs', args: {} }])
  expect(app.stored).toEqual(['[{"id":"go.logs","args":{}}]'])
})

it('does not note a dangerous command, nor one the palette does not list', async () => {
  const app = fixture()
  await buttonFor({ command: 'vehicle.disarm' }, app).trigger('click')
  await buttonFor({ command: 'palette.open' }, app).trigger('click')
  await flushPromises()

  expect(app.ctx.ran.map(run => run.id)).toEqual(['vehicle.disarm'])
  expect(app.palette.open.value).toBe(true)
  expect(app.host.recent.entries()).toEqual([])
})

it.each([
  ['a middle click', { button: 1 }],
  ['Ctrl', { ctrlKey: true }],
  ['Shift', { shiftKey: true }],
  ['Alt', { altKey: true }],
  ['Cmd', { metaKey: true }],
])('leaves %s to the browser: a link opened elsewhere is not the command', (_name, init) => {
  const app = fixture()
  const invoke = vi.spyOn(app.host.registry, 'invoke')
  const wrapper = buttonFor({ command: 'go.logs' }, app)
  const click = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
  wrapper.element.dispatchEvent(click)

  expect(click.defaultPrevented).toBe(false)
  expect(invoke).not.toHaveBeenCalled()
})

it('is an aria-disabled button, not a native disabled one, with the reason as its description', () => {
  const wrapper = buttonFor({ command: BLOCKED })

  expect(wrapper.element.tagName).toBe('BUTTON')
  expect(wrapper.attributes('aria-disabled')).toBe('true')
  expect(wrapper.attributes('disabled')).toBeUndefined()
  const described = wrapper.attributes('aria-describedby') as string
  expect(wrapper.get(`#${described}`).text()).toBe('Connect to a vehicle first.')
  // The reason is not drawn: it is not part of what the button shows.
  expect(wrapper.get(`#${described}`).attributes('hidden')).toBeDefined()
})

it('can be focused when it may not run, so its reason can be reached', () => {
  const button = buttonFor({ command: BLOCKED }).element as HTMLElement
  button.focus()

  expect(document.activeElement).toBe(button)
})

it('follows the context: may run once the vehicle is connected', async () => {
  const app = fixture()
  const wrapper = buttonFor({ command: 'vehicle.reboot' }, app)
  expect(wrapper.attributes('aria-disabled')).toBe('true')

  app.ctx.connected.value = true
  await flushPromises()

  expect(wrapper.attributes('aria-disabled')).toBeUndefined()
})

/**
 * A command that leads to the Logs screen and may run while the ref says so.
 *
 * @param enabled whether it may run
 * @returns the command
 */
function linkThatTurns(enabled: Ref<boolean>): Command<Ctx> {
  return {
    id: 'test.link',
    labelKey: 'go.logs',
    groupKey: 'group.navigate',
    icon: 'file',
    href: '/logs',
    isEnabled: () => (enabled.value ? ENABLED : disabled('reason.notConnected')),
    run: () => undefined,
  }
}

it('stays the same element and keeps the focus when a link turns off: an <a> with no href', async () => {
  const enabled = ref(true)
  const wrapper = buttonFor({ command: linkThatTurns(enabled) })
  const element = wrapper.element as HTMLElement
  element.focus()
  expect([element.tagName, element.getAttribute('href')]).toEqual(['A', '/logs'])

  enabled.value = false
  await flushPromises()

  expect(wrapper.element).toBe(element)
  expect(document.activeElement).toBe(element)
  expect([element.tagName, element.hasAttribute('href')]).toEqual(['A', false])
  expect(['role', 'tabindex', 'aria-disabled'].map(name => element.getAttribute(name))).toEqual(['link', '0', 'true'])
})

it('is a real link again when it may run again, still the same element with the focus on it', async () => {
  const enabled = ref(false)
  const wrapper = buttonFor({ command: linkThatTurns(enabled) })
  const element = wrapper.element as HTMLElement
  element.focus()

  enabled.value = true
  await flushPromises()

  expect(wrapper.element).toBe(element)
  expect(document.activeElement).toBe(element)
  expect(element.getAttribute('href')).toBe('/logs')
  expect(element.hasAttribute('aria-disabled')).toBe(false)
})

it('does nothing when pressed while it may not run', async () => {
  const app = fixture()
  const invoke = vi.spyOn(app.host.registry, 'invoke')
  const wrapper = buttonFor({ command: 'vehicle.reboot' }, app)
  const event = new MouseEvent('click', { bubbles: true, cancelable: true })

  wrapper.element.dispatchEvent(event)
  await flushPromises()

  expect(invoke).not.toHaveBeenCalled()
  expect(event.defaultPrevented).toBe(true)
})

it('says in a toast why a command it ran did not run after all (the state changed under it)', async () => {
  const app = fixture()
  app.ctx.connected.value = true
  const wrapper = buttonFor({ command: 'vehicle.reboot' }, app)
  vi.spyOn(app.host.registry, 'invoke').mockResolvedValue({ status: 'disabled', reasonKey: 'reason.notConnected' })
  await wrapper.trigger('click')
  await flushPromises()

  expect(useToasts().visible.value.map(toast => [toast.severity, toast.text]))
    .toEqual([['warning', 'Connect to a vehicle first.']])
})

it('says in a toast that a command failed', async () => {
  const app = fixture()
  const wrapper = buttonFor({ command: 'go.logs' }, app)
  vi.spyOn(app.host.registry, 'invoke').mockResolvedValue({ status: 'failed', error: new Error('no') })
  await wrapper.trigger('click')
  await flushPromises()

  expect(useToasts().visible.value.map(toast => [toast.severity, toast.text])).toEqual([['error', 'The command failed.']])
})

it.each([
  ['top', ['icon', 'label']],
  ['left', ['icon', 'label']],
  ['right', ['label', 'icon']],
  ['bottom', ['label', 'icon']],
] as const)('puts the icon %s: the parts in the order they are read, a class for it, and the same name', (position, order) => {
  const wrapper = buttonFor({ command: 'go.logs', iconPosition: position })
  const parts = wrapper.findAll('span').map(span => (span.find('svg').exists() ? 'icon' : 'label'))

  expect(parts).toEqual(order)
  expect(wrapper.classes()).toContain(`icon-${position}`)
  expect(wrapper.text()).toBe('Logs')
})

it('has the words alone with no icon position', () => {
  const wrapper = buttonFor({ command: 'go.logs', iconPosition: 'none' })

  expect(wrapper.find('svg').exists()).toBe(false)
  expect(wrapper.classes()).toContain('icon-none')
  expect(wrapper.text()).toBe('Logs')
})

it('is only the icon when asked, with the words as the accessible name and the tooltip', () => {
  const wrapper = buttonFor({ command: 'go.logs', iconOnly: true })

  expect(wrapper.attributes('aria-label')).toBe('Logs')
  expect(wrapper.attributes('title')).toBe('Logs')
  expect(wrapper.get('.visually-hidden').text()).toBe('Logs')
  expect(wrapper.find('svg').exists()).toBe(true)
})

it('keeps the words for icon-only when the command has no icon: nothing else would be drawn', () => {
  const wrapper = buttonFor({ command: NO_ICON, iconOnly: true })

  expect(wrapper.find('svg').exists()).toBe(false)
  expect(wrapper.find('.visually-hidden').exists()).toBe(false)
  expect(wrapper.classes()).not.toContain('icon-only')
  expect(wrapper.text()).toBe('Reboot flight controller')
})

it.each([
  ['rail', ['rail-item'], ['kit-button']],
  ['default', ['kit-button'], ['primary', 'flight', 'rail-item']],
  ['primary', ['kit-button', 'primary'], ['flight', 'rail-item']],
  ['flight', ['kit-button', 'flight'], ['primary', 'rail-item']],
  ['plain', [], ['kit-button', 'primary', 'flight', 'rail-item']],
] as const)('is the %s look: the classes of the rail or of the kit button, and no other', (look, has, hasNot) => {
  const wrapper = buttonFor({ command: 'go.logs', look })

  expect(wrapper.classes()).toEqual(expect.arrayContaining([...has]))
  expect(hasNot.filter(name => wrapper.classes().includes(name))).toEqual([])
})

it.each(['rail', 'default', 'primary', 'flight'] as const)('does not change what the %s look says or disables', look => {
  const wrapper = buttonFor({ command: 'go.logs', look })

  expect([wrapper.text(), wrapper.attributes('href')]).toEqual(['Logs', '/logs'])
  expect(buttonFor({ command: BLOCKED, look }).attributes('aria-disabled')).toBe('true')
})

it('is the kit\'s default look when none is asked for, with the icon over the words', () => {
  expect(buttonFor({ command: 'go.logs' }).classes()).toEqual(expect.arrayContaining(['kit-button', 'icon-top']))
})

it('runs a command with fixed arguments, in the caller\'s words, with the keys of those arguments', async () => {
  const app = fixture()
  const wrapper = buttonFor({ command: 'vehicle.mode', args: { mode: 'LOITER' }, label: 'Loiter' }, app)

  expect(wrapper.text()).toBe('Loiter')
  expect(wrapper.attributes('title')).toBe('(Ctrl+Alt+L)')
  await wrapper.trigger('click')
  await flushPromises()
  expect(app.ctx.ran).toEqual([{ id: 'vehicle.mode', args: { mode: 'LOITER' } }])
})
