// The registry's questions on the page: a confirmation (Cancel first, a plain OK or a hold) and an asking command's dialog made
// from its schema, prefilled, checked, its OK running the real command through `invoke` without a second confirmation.
import { type Args, type Command, CommandRegistry, ENABLED } from '@flight-deck/commands'
import { type VueWrapper, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { type CommandDialogState, createCommandDialogs } from '../dialogs'
import { type Ctx, type Fixture, fixture, mountWith } from '../testing/fixture'
import CommandDialogs from './CommandDialogs.vue'

const mounted: VueWrapper[] = []

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  document.body.innerHTML = ''
})

/** What ran, with its arguments. */
const ran: Args[] = []

/**
 * A takeoff that takes an altitude, a direction and a kind.
 *
 * @param id its id
 * @param dangerous whether it is dangerous
 * @returns the command
 */
function takeoff(id: string, dangerous: boolean): Command<Ctx> {
  return {
    id,
    labelKey: 'takeoff',
    groupKey: 'group.vehicle',
    dangerous,
    args: {
      altitude: { type: 'number', labelKey: 'alt', unit: 'm', min: 1, max: 120 },
      north: { type: 'boolean', labelKey: 'north' },
      kind: { type: 'enum', labelKey: 'kind', options: [{ value: 'a', labelKey: 'A' }, { value: 'b', labelKey: 'B' }] },
    },
    isEnabled: () => ENABLED,
    confirmation: () => ({ titleKey: 'sure', bodyKey: 'really' }),
    run: (_ctx, args) => {
      ran.push(args)
    },
  }
}

/**
 * The test app with a registry whose questions are the dialogs, and the dialogs on the page.
 *
 * @returns the app, its dialogs and the page
 */
function setup(): { app: Fixture, dialogs: CommandDialogState<Ctx>, wrapper: VueWrapper } {
  ran.length = 0
  const base = fixture()
  const dialogs = createCommandDialogs<Ctx>({ prefill: (_command, last) => ({ altitude: 10, ...last }) })
  const registry = new CommandRegistry<Ctx>({ context: () => base.ctx, confirm: dialogs.confirm, ask: dialogs.ask })
  registry.registerPair(takeoff('takeoff', false))
  registry.registerPair(takeoff('risky', true))
  const app = { ...base, host: { ...base.host, registry } }
  const wrapper = mountWith(CommandDialogs, app, { props: { dialogs } })
  mounted.push(wrapper)

  return { app, dialogs, wrapper }
}

it('asks for the arguments in a form made from the schema, prefilled, and runs the command with them', async () => {
  const { app, wrapper } = setup()
  const result = app.host.registry.invoke('takeoff.ask')
  await flushPromises()
  const input = wrapper.find<HTMLInputElement>('[data-arg="altitude"] input')
  expect(input.element.value).toBe('10')
  expect(wrapper.find('[data-arg="altitude"] label').text()).toBe('alt (m)')
  await wrapper.find('[data-arg="kind"] input').trigger('click')
  expect(wrapper.findAll('[data-arg="kind"] [role="option"]').map(o => o.text())).toEqual(['A', 'B'])
  await input.setValue('35')
  await wrapper.find('[data-arg="north"] input').setValue(true)
  await wrapper.findAll('[data-arg="kind"] [role="option"]')[1]!.trigger('click')
  await wrapper.find('form').trigger('submit')
  await expect(result).resolves.toMatchObject({ status: 'done' })
  expect(ran).toEqual([{ altitude: 35, north: true, kind: 'b' }])
  expect(wrapper.find('dialog').exists()).toBe(false)
})

it('shows what is wrong once OK is tried, and does not run', async () => {
  const { app, dialogs, wrapper } = setup()
  void app.host.registry.invoke('takeoff.ask')
  await flushPromises()
  expect(wrapper.find('.command-arg-problem').exists()).toBe(false)
  await wrapper.find('[data-arg="altitude"] input').setValue('500')
  await wrapper.find('form').trigger('submit')
  expect(wrapper.find('.command-arg-problem').text()).toBe('commands.args.range')
  expect(wrapper.find('[data-arg="altitude"] input').attributes('aria-invalid')).toBe('true')
  expect(ran).toEqual([])
  expect(dialogs.current.value?.kind).toBe('ask')
})

it('cancels: nothing runs', async () => {
  const { app, wrapper } = setup()
  const result = app.host.registry.invoke('takeoff.ask')
  await flushPromises()
  await wrapper.find('[data-answer="no"]').trigger('click')
  await expect(result).resolves.toEqual({ status: 'done', value: null })
  expect(ran).toEqual([])
})

it('confirms a dangerous asking command with a hold, not with Enter', async () => {
  const { app, dialogs, wrapper } = setup()
  void app.host.registry.invoke('risky.ask')
  await flushPromises()
  expect(wrapper.find('[data-answer="yes"]').classes()).toContain('kit-hold')
  await wrapper.find('form').trigger('submit')
  expect(dialogs.current.value?.kind).toBe('ask')
  expect(ran).toEqual([])
})

it('asks a confirmation with Cancel focused first, and runs on its OK', async () => {
  const { app, wrapper } = setup()
  const result = app.host.registry.invoke('takeoff', { altitude: 5, north: false, kind: 'a' })
  await flushPromises()
  expect(wrapper.find('h2').text()).toBe('sure')
  expect(wrapper.find('.command-confirm-body').text()).toBe('really')
  expect(document.activeElement?.getAttribute('data-answer')).toBe('no')
  await wrapper.find('[data-answer="yes"]').trigger('click')
  await expect(result).resolves.toMatchObject({ status: 'done' })
  expect(ran).toHaveLength(1)
})

it('answers no to a confirmation on Cancel', async () => {
  const { app, wrapper } = setup()
  const result = app.host.registry.invoke('takeoff', { altitude: 5, north: false, kind: 'a' })
  await flushPromises()
  await wrapper.find('[data-answer="no"]').trigger('click')
  await expect(result).resolves.toEqual({ status: 'cancelled' })
})

it('asks for a hold when the question says so, and says it must be held when it is only clicked', async () => {
  const { dialogs, wrapper } = setup()
  void dialogs.confirm({ titleKey: 'sure', bodyKey: 'really', hold: true })
  await flushPromises()
  const yes = wrapper.find('[data-answer="yes"]')
  expect(yes.classes()).toContain('kit-hold')
  await yes.trigger('click')
  expect(wrapper.find('[role="status"]').text()).toBe('Press and hold the button until it fills.')
  expect(dialogs.current.value?.kind).toBe('confirm')
})

it('offers the app\'s choices as a list, keeps the value it starts from, and runs the command with the one chosen', async () => {
  ran.length = 0
  const base = fixture()
  const dialogs = createCommandDialogs<Ctx>({
    prefill: () => ({ altitude: 15 }),
    choices: () => Promise.resolve({ altitude: [{ value: '30', label: '30 m' }, { value: '60', label: '60 m' }] }),
  })
  const registry = new CommandRegistry<Ctx>({ context: () => base.ctx, confirm: dialogs.confirm, ask: dialogs.ask })
  registry.registerPair(takeoff('takeoff', false))
  const wrapper = mountWith(CommandDialogs, { ...base, host: { ...base.host, registry } }, { props: { dialogs } })
  mounted.push(wrapper)
  const result = registry.invoke('takeoff.ask')
  await flushPromises()
  expect(wrapper.find<HTMLInputElement>('[data-arg="altitude"] input').element.value).toBe('15')
  await wrapper.find('[data-arg="altitude"] input').trigger('click')
  expect(wrapper.findAll('[data-arg="altitude"] [role="option"]').map(o => o.text())).toEqual(['15', '30 m', '60 m'])
  await wrapper.findAll('[data-arg="altitude"] [role="option"]')[2]!.trigger('click')
  await wrapper.find('form').trigger('submit')
  await expect(result).resolves.toMatchObject({ status: 'done' })
  expect(ran).toEqual([{ altitude: 60, north: false, kind: 'a' }])
})

it('has no Cancel for the command that must be answered, and only for it', async () => {
  const { app, wrapper } = setup()
  await wrapper.setProps({ required: 'takeoff' })
  void app.host.registry.invoke('takeoff.ask')
  await flushPromises()
  expect(wrapper.find('[data-answer="no"]').exists()).toBe(false)
  void app.host.registry.invoke('risky.ask')
  await flushPromises()
  expect(wrapper.find('[data-answer="no"]').exists()).toBe(true)
})
