// A small application for the tests of the command parts: a registry of a few commands (screens, a reboot that needs a
// vehicle, a dangerous disarm, flight modes as entries, a parameter provider, the palette's own command), the host around it,
// and a mount that provides it. Not part of the package's exports.
import {
  type Args,
  type ArgsSchema,
  type Binding,
  type Command,
  CommandRegistry,
  ENABLED,
  type Entry,
  type PaletteProvider,
  defaultBindings,
  disabled,
  fold,
} from '@flight-deck/commands'
import { type VueWrapper, mount } from '@vue/test-utils'
import { type Component, type Ref, defineComponent, h, ref, shallowRef } from 'vue'
import { createI18n } from 'vue-i18n'
import { type CommandHost, provideCommands } from '../host'
import { commandMessages } from '../i18n'
import { type PaletteToggle, createPaletteState, createRecentList, toggleUnlessCovered } from '../state'
import { useCommandKeys } from '../useCommandKeys'

/** The parts' own messages, as an app gives them. */
export const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: commandMessages } })

/** The app's words: the labels, groups and reasons of the test commands. */
const WORDS: Record<string, string> = {
  'group.navigate': 'Navigate',
  'group.vehicle': 'Vehicle',
  'group.parameter': 'Parameter',
  'group.app': 'Application',
  'go.parameters': 'Switch to Parameters',
  'go.parameters.button': 'Parameters',
  'go.logs': 'Switch to Logs',
  'go.logs.button': 'Logs',
  'go.plan': 'Switch to Plan',
  'go.plan.button': 'Plan',
  'reboot': 'Reboot flight controller',
  'disarm': 'Disarm the vehicle',
  'mode': 'Flight mode',
  'param.select': 'Show a parameter',
  'palette.open': 'Show command palette',
  'settings': 'Open settings',
  'settings.keyword': 'preferences',
  'reason.notConnected': 'Connect to a vehicle first.',
  'reason.busy': 'Wait for {what} to finish.',
}

/**
 * A word of the test app, with its parameters put in.
 *
 * @param key the message
 * @param params its parameters
 * @returns the text
 */
export function say(key: string, params: Record<string, unknown> = {}): string {
  return (WORDS[key] ?? key).replaceAll(/\{(?<name>\w+)\}/gu, (_all, name: string) => String(params[name]))
}

/** What the test commands run in. */
export interface Ctx {
  /** The screen shown. */
  path: Ref<string>
  /** Whether a vehicle is connected. */
  connected: Ref<boolean>
  /** What ran, in order. */
  ran: { id: string, args: Args }[]
}

/**
 * A command that goes to a screen.
 *
 * @param name the screen
 * @param weight its popularity
 * @param icon its icon
 * @returns the command
 */
function goTo(name: string, weight: number, icon: string): Command<Ctx> {
  const path = `/${name}`

  return {
    id: `go.${name}`,
    labelKey: `go.${name}`,
    buttonLabelKey: `go.${name}.button`,
    groupKey: 'group.navigate',
    icon,
    href: path,
    weight,
    isActive: ctx => ctx.path.value === path,
    isEnabled: () => ENABLED,
    run: ctx => {
      ctx.path.value = path
      ctx.ran.push({ id: `go.${name}`, args: {} })
    },
  }
}

/**
 * A command that notes that it ran.
 *
 * @param base what it is
 * @returns the command
 */
function noting(base: Omit<Command<Ctx>, 'run' | 'isEnabled'> & Partial<Pick<Command<Ctx>, 'isEnabled'>>): Command<Ctx> {
  return {
    isEnabled: () => ENABLED,
    ...base,
    run: (ctx, args) => {
      ctx.ran.push({ id: base.id, args })
    },
  }
}

/** The modes the vehicle has. */
const MODES = ['RTL', 'LOITER', 'AUTO']

/** The test parameters, and the ones starred. */
export const PARAMS = ['BATT_CAPACITY', 'BATT_MONITOR', 'FENCE_RADIUS', 'RTL_ALT']

/** The argument of the parameters' command. */
const NAME: ArgsSchema = { name: { type: 'string', labelKey: 'param.select' } }

/** The keys of the settings. */
const COMMA = [{ chord: 'Mod+,' }]

/**
 * The commands of the test app, the palette's own among them.
 *
 * @param palette the palette's state
 * @returns the commands
 */
function commands(palette: PaletteToggle): Command<Ctx>[] {
  const needsVehicle = (ctx: Ctx) => (ctx.connected.value ? ENABLED : disabled('reason.notConnected'))
  const modes = (): Entry[] => MODES.map(mode => ({ id: 'vehicle.mode', args: { mode }, label: `Flight mode: ${mode}` }))

  return [
    goTo('parameters', 80, 'sliders'),
    goTo('plan', 80, 'route'),
    goTo('logs', 40, 'file'),
    noting({ id: 'vehicle.reboot', labelKey: 'reboot', groupKey: 'group.vehicle', icon: 'refresh', isEnabled: needsVehicle }),
    noting({ id: 'vehicle.disarm', labelKey: 'disarm', groupKey: 'group.vehicle', dangerous: true, weight: 90 }),
    noting({
      id: 'vehicle.mode',
      labelKey: 'mode',
      groupKey: 'group.vehicle',
      args: { mode: { type: 'enum', labelKey: 'mode', options: MODES.map(value => ({ value, labelKey: value })) } },
      entries: modes,
      keys: [{ chord: 'Ctrl+Alt+L', args: { mode: 'LOITER' } }],
    }),
    noting({ id: 'params.select', labelKey: 'param.select', groupKey: 'group.parameter', listed: false, args: NAME }),
    noting({ id: 'app.settings', labelKey: 'settings', groupKey: 'group.app', keywordKeys: ['settings.keyword'], keys: COMMA }),
    {
      id: 'palette.open', labelKey: 'palette.open', groupKey: 'group.app', listed: false, keys: [{ chord: 'Mod+P' }],
      isEnabled: () => ENABLED, run: () => toggleUnlessCovered(palette),
    },
  ]
}

/**
 * The parameters as a palette provider: a name that contains the query, the starred ones first.
 *
 * @param starred the starred names
 * @returns the provider
 */
function parameters(starred: readonly string[]): PaletteProvider {
  const entry = (name: string): Entry => ({
    id: 'params.select', args: { name }, label: name, detail: `About ${name}`, starred: starred.includes(name),
  })

  return {
    commandId: 'params.select',
    search: query => PARAMS.filter(name => fold(name).includes(fold(query.trim())))
      .map(entry)
      .toSorted((a, b) => Number(b.starred) - Number(a.starred)),
    resolve: args => (PARAMS.includes(String(args.name)) ? entry(String(args.name)) : null),
  }
}

/** The test app: its host, and what the tests look at. */
export interface Fixture {
  /** The host the parts are given. */
  host: CommandHost<Ctx>
  /** The context's state. */
  ctx: Ctx
  /** The palette's state. */
  palette: PaletteToggle
  /** What the recent list stored, last first. */
  stored: string[]
  /** The bindings in effect. */
  bindings: Ref<Binding[]>
}

/**
 * The test app.
 *
 * @param options what differs
 * @param options.starred the starred parameters
 * @param options.recent the recent list's stored text
 * @returns the app
 */
export function fixture(options: { starred?: string[], recent?: string } = {}): Fixture {
  const ctx: Ctx = { path: ref('/plan'), connected: ref(false), ran: [] }
  const confirm = () => Promise.resolve(true)
  const registry = new CommandRegistry<Ctx>({ context: () => ctx, confirm, ask: () => Promise.resolve(null) })
  const palette = createPaletteState()
  commands(palette).forEach(command => registry.register(command))
  const stored: string[] = []
  const recent = createRecentList(options.recent, text => stored.unshift(text))
  const bindings = shallowRef(defaultBindings(registry.list() as Command<unknown>[]))
  const provider = parameters(options.starred ?? [])
  const host: CommandHost<Ctx> = {
    registry, context: () => ctx, say, recent, palette, providers: () => [provider], bindings: () => bindings.value,
  }

  return { host, ctx, palette, stored, bindings }
}

/** What a mount is given. */
export interface MountOptions {
  /** The component's props. */
  props?: Record<string, unknown>
  /** The scopes the keys are in; the keys are not listened for when omitted. */
  scopes?: () => string[]
}

/** Listens for the keys of the commands. */
const Keys = defineComponent({
  props: { scopes: { type: Function, required: true } },
  setup(props) {
    useCommandKeys(() => (props.scopes as () => string[])())

    return () => null
  },
})

/**
 * Mounts a component under a root that provides the host, in the document.
 *
 * @param component the component
 * @param app the test app
 * @param options its props, and the keys' scopes
 * @returns the mounted root
 */
export function mountWith(component: Component, app: Fixture, options: MountOptions = {}): VueWrapper {
  const { scopes } = options
  const Root = defineComponent({
    setup() {
      provideCommands(app.host)
      const own = () => h(component, options.props ?? {})

      return scopes === undefined ? own : () => h('div', [own(), h(Keys, { scopes })])
    },
  })

  return mount(Root, { global: { plugins: [i18n] }, attachTo: document.body })
}
