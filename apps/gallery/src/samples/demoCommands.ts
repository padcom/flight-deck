// A small registry for the command parts' samples: two pages, a demo vehicle to connect, a reboot that needs it, a save with
// a key, flight modes as palette entries, a parameter provider, and the palette's own command (Ctrl+P, ⌘P on a Mac). What a
// command does is said in a line under the samples; nothing leaves the page.
import {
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
import {
  type CommandHost,
  type PaletteToggle,
  createPaletteState,
  createRecentList,
  toggleUnlessCovered,
} from '@flight-deck/ui-commands'
import { type Ref, ref } from 'vue'
import type { Router } from 'vue-router'

/** What the demo commands run in. */
export interface DemoContext {
  /** The gallery's router (the two sample pages). */
  router: Router
  /** Whether the demo vehicle is connected. */
  connected: Ref<boolean>
  /** What the last command did, said under the samples. */
  said: Ref<string>
  /** A message of the gallery. */
  say(key: string, params?: Record<string, unknown>): string
}

/** A command as the demo writes it: it may run unless it says otherwise, and what it does is said. */
type DemoCommand = Omit<Command<DemoContext>, 'run' | 'isEnabled'> & Partial<Pick<Command<DemoContext>, 'isEnabled'>>

/**
 * A command that says that it ran.
 *
 * @param base what it is
 * @param does what it does besides saying so
 * @returns the command
 */
function saying(base: DemoCommand, does?: (ctx: DemoContext) => Promise<unknown> | void): Command<DemoContext> {
  return {
    isEnabled: () => ENABLED,
    ...base,
    run: async (ctx, args) => {
      await does?.(ctx)
      ctx.said.value = ctx.say('gallery.commands.ran', { what: ctx.say(base.labelKey), args: JSON.stringify(args) })
    },
  }
}

/**
 * A command that goes to a sample page: a link.
 *
 * @param name the page
 * @param path its path
 * @param icon its icon
 * @returns the command
 */
function goTo(name: string, path: string, icon: string): Command<DemoContext> {
  return saying({
    id: `demo.go.${name}`,
    labelKey: `gallery.commands.go.${name}`,
    buttonLabelKey: `gallery.commands.go.${name}Button`,
    groupKey: 'gallery.commands.group.navigate',
    icon,
    href: path,
    weight: 60,
    isActive: ctx => ctx.router.currentRoute.value.path === path,
  }, ctx => ctx.router.push(path))
}

/** The groups of the commands that are not the vehicle's or the pages'. */
const FILE = 'gallery.commands.group.file'
const PARAM = 'gallery.commands.group.param'
const APP = 'gallery.commands.group.app'

/** The demo vehicle's flight modes. */
const MODES = ['LOITER', 'RTL', 'AUTO']

/** The keys of Save and of the palette. */
const SAVE_KEYS = [{ chord: 'Mod+S' }]
const PALETTE = [{ chord: 'Mod+P' }]

/** The argument of the mode command, and of the parameter command. */
const MODE_ARGS: ArgsSchema = {
  mode: { type: 'enum', labelKey: 'gallery.commands.mode', options: MODES.map(value => ({ value, labelKey: value })) },
}
const NAME: ArgsSchema = { name: { type: 'string', labelKey: 'gallery.commands.param' } }

/**
 * The demo's commands.
 *
 * @param palette the palette's state
 * @returns them
 */
function demoCommands(palette: PaletteToggle): Command<DemoContext>[] {
  const vehicle = 'gallery.commands.group.vehicle'
  const needed = (ctx: DemoContext) => (ctx.connected.value ? ENABLED : disabled('gallery.commands.notConnected'))
  const modes = (ctx: DemoContext): Entry[] => MODES.map(mode => ({
    id: 'demo.mode', args: { mode }, label: ctx.say('gallery.commands.modeOf', { mode }),
  }))

  const toggle = (ctx: DemoContext) => {
    ctx.connected.value = !ctx.connected.value
  }

  return [
    goTo('first', '/', 'grid'),
    goTo('second', '/second', 'route'),
    saying({ id: 'demo.connect', labelKey: 'gallery.commands.connect', groupKey: vehicle, icon: 'connect', weight: 90 }, toggle),
    saying({ id: 'demo.reboot', labelKey: 'gallery.commands.reboot', groupKey: vehicle, icon: 'refresh', isEnabled: needed }),
    saying({ id: 'demo.save', labelKey: 'gallery.commands.save', groupKey: FILE, icon: 'save', keys: SAVE_KEYS }),
    saying({ id: 'demo.mode', labelKey: 'gallery.commands.mode', groupKey: vehicle, args: MODE_ARGS, entries: modes }),
    saying({ id: 'demo.param', labelKey: 'gallery.commands.param', groupKey: PARAM, listed: false, args: NAME }),
    saying(
      { id: 'demo.palette', labelKey: 'gallery.commands.palette', groupKey: APP, icon: 'search', listed: false, keys: PALETTE },
      () => toggleUnlessCovered(palette),
    ),
  ]
}

/** The demo's parameters, the first one starred. */
const PARAMS = ['BATT_CAPACITY', 'BATT_MONITOR', 'FENCE_RADIUS', 'RTL_ALT', 'WPNAV_SPEED']

/**
 * The demo parameters as a palette provider.
 *
 * @param say a message of the gallery
 * @returns the provider
 */
function demoParameters(say: DemoContext['say']): PaletteProvider {
  const entry = (name: string): Entry => ({
    id: 'demo.param', args: { name }, label: name, detail: say('gallery.commands.paramDetail'), starred: name === PARAMS[0],
  })

  return {
    commandId: 'demo.param',
    search: query => PARAMS.filter(name => fold(name).includes(fold(query.trim()))).map(entry),
    resolve: args => (PARAMS.includes(String(args.name)) ? entry(String(args.name)) : null),
  }
}

/** The demo: the host the samples are given, and the state they show. */
export interface Demo {
  /** The host. */
  host: CommandHost<DemoContext>
  /** The context's state. */
  ctx: DemoContext
}

/**
 * The demo host.
 *
 * @param router the gallery's router
 * @param say a message of the gallery
 * @returns the demo
 */
export function createDemo(router: Router, say: DemoContext['say']): Demo {
  const ctx: DemoContext = { router, connected: ref(false), said: ref(''), say }
  const registry = new CommandRegistry<DemoContext>({
    context: () => ctx, confirm: () => Promise.resolve(true), ask: () => Promise.resolve(null),
  })
  const palette = createPaletteState()
  demoCommands(palette).forEach(command => registry.register(command))
  const bindings: Binding[] = defaultBindings(registry.list() as Command<unknown>[])
  const provider = demoParameters(say)
  const mac = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')
  const host: CommandHost<DemoContext> = {
    registry, context: () => ctx, say, recent: createRecentList(), palette, mac,
    providers: () => [provider], bindings: () => bindings, hrefOf: route => router.resolve(route).href,
  }

  return { host, ctx }
}
