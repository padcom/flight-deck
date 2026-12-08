// The commands of the settings (Mission Planner's Planner page): change one, and the keyboard shortcuts.
import {
  type Args, type ArgsSchema, type Availability, type Command, ENABLED, bindingProblem, disabled,
} from '@flight-deck/commands'
import { sealed } from '../password'
import { TEXT_SETTINGS, isPreference } from '../preferences'
import { PROVIDERS } from '../map/providers'
import { MOST_TILES, tilesOf } from '../map/tiles'
import { type KeyChange, type Slot, readChanges } from '../shortcuts'
import type { FlightContext } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.app'

/** The page of the keyboard shortcuts. */
const PAGE = 'config.shortcuts'

/** What names a shortcut: the command, its arguments (as JSON) and its scope. */
const SLOT_ARGS: ArgsSchema = {
  id: { type: 'string', labelKey: 'cmd.keys.idArg' }, args: { type: 'string', labelKey: 'cmd.keys.argsArg' },
  scope: { type: 'string', labelKey: 'cmd.keys.scopeArg' },
}

/** The settings that are texts. */
const TEXTS = new Set<unknown>(TEXT_SETTINGS)

/** The numbers a setting may be: text that is one becomes it. */
const WHOLE = /^\d+$/u

/**
 * What a text says.
 *
 * @param text the text
 * @returns a number or yes or no when it is one, else the text
 */
function plainValue(text: string): unknown {
  if (text === 'true' || text === 'false') {
    return text === 'true'
  }

  return WHOLE.test(text) ? Number(text) : text
}

/**
 * A setting's value, of the arguments that say it.
 *
 * @param args the arguments
 * @param args.name the setting
 * @param args.value the value
 * @returns a number or yes or no when it is one, else the text
 */
function valueOf(args: Args): unknown {
  const text = String(args.value)

  return TEXTS.has(args.name) ? text : plainValue(text)
}

/**
 * The shortcut that arguments name.
 *
 * @param args the arguments
 * @returns the shortcut, its arguments none when they are not JSON
 */
function slotOf(args: Args): Slot {
  const named = { id: String(args.id), scope: String(args.scope) }
  try {
    return { ...named, args: JSON.parse(String(args.args)) as Args }
  } catch {
    return { ...named, args: {} }
  }
}

/**
 * Whether keys may be given to a command.
 *
 * @param command the command, if there is one of the name
 * @param chord the keys ('' for none)
 * @returns the availability
 */
function bindable(command: Command<FlightContext> | undefined, chord: string): Availability {
  if (command === undefined) {
    return disabled('keys.unknown')
  }
  const problem = chord === '' ? null : bindingProblem(command as Command<unknown>, chord)

  return problem === null ? ENABLED : disabled(problem)
}

/**
 * The shortcuts of a file.
 *
 * @param text the file's text
 * @returns the changes, or undefined when it has none
 */
function changesOf(text: string): KeyChange[] | undefined {
  try {
    return readChanges(JSON.parse(text))
  } catch {
    return undefined
  }
}

/**
 * Takes the shortcuts of a file the user chooses.
 *
 * @param ctx the context
 */
async function importKeys(ctx: FlightContext): Promise<void> {
  const text = await ctx.files.open('.json')
  if (text === null) {
    return
  }
  const changes = changesOf(text)
  if (changes === undefined) {
    ctx.toasts.push({ id: 'keys.import', severity: 'error', text: ctx.say('keys.notAFile') })
  } else {
    ctx.shortcuts.replace(changes)
  }
}

/**
 * The commands of the shortcuts.
 *
 * @param find finds a command by its id
 * @returns the commands
 */
function keyCommands(find: (id: string) => Command<FlightContext> | undefined): Command<FlightContext>[] {
  return [
    {
      id: 'keys.set', labelKey: 'cmd.keys.set', groupKey: GROUP, listed: false,
      args: { ...SLOT_ARGS, chord: { type: 'string', labelKey: 'cmd.keys.chordArg', optional: true } },
      isEnabled: (_, args) => bindable(find(String(args.id)), String(args.chord ?? '')),
      run: (ctx, args) => {
        const chord = String(args.chord ?? '')
        ctx.shortcuts.set(slotOf(args), chord === '' ? null : chord)
      },
    },
    {
      id: 'keys.reset', labelKey: 'cmd.keys.reset', groupKey: GROUP, listed: false, args: SLOT_ARGS,
      isEnabled: () => ENABLED, run: (ctx, args) => ctx.shortcuts.reset(slotOf(args)),
    },
    {
      id: 'keys.resetAll', labelKey: 'cmd.keys.resetAll', groupKey: GROUP, dangerous: true,
      confirmation: () => ({ titleKey: 'keys.confirm.title', bodyKey: 'keys.confirm.body' }),
      isEnabled: ctx => (ctx.shortcuts.changes.value.length > 0 ? ENABLED : disabled('keys.unchanged')),
      run: ctx => ctx.shortcuts.reset(),
    },
    {
      id: 'keys.export', labelKey: 'cmd.keys.export', groupKey: GROUP, isEnabled: () => ENABLED,
      run: ctx => ctx.files.save('flight-deck-shortcuts.json', `${JSON.stringify(ctx.shortcuts.changes.value, null, 2)}\n`),
    },
    { id: 'keys.import', labelKey: 'cmd.keys.import', groupKey: GROUP, isEnabled: () => ENABLED, run: importKeys },
  ]
}

/** The zooms an area is kept at. */
const ZOOMS = [10, 18] as const

/**
 * The places that say which area is kept: the mission's, and the polygon's.
 *
 * @param ctx the context
 * @returns the places
 */
function area(ctx: FlightContext): { lat: number, lon: number }[] {
  return [...ctx.plan.pins.value, ...ctx.areas.areas.value.polygon]
}

/**
 * Keeps tiles, two at a time.
 *
 * @param ctx the context
 * @param tiles the tiles
 * @returns how many were kept
 */
async function keepAll(ctx: FlightContext, tiles: readonly [number, number, number][]): Promise<number> {
  const half = async (which: number): Promise<number> => {
    let done = 0
    for (const tile of tiles.filter((_, i) => i % 2 === which)) {
      // eslint-disable-next-line no-await-in-loop -- one after the other, as the server wants it
      const kept = await ctx.tiles.keep(...tile)
      done += Number(kept)
    }

    return done
  }
  const [a, b] = await Promise.all([half(0), half(1)])

  return a + b
}

/**
 * Keeps the map of the mission's area.
 *
 * @param ctx the context
 */
async function keepMap(ctx: FlightContext): Promise<void> {
  const tiles = tilesOf(area(ctx), ...ZOOMS)
  if (tiles.length > MOST_TILES) {
    ctx.toasts.push({ id: 'map.keep', severity: 'error', text: ctx.say('planner.keep.tooMany', { most: MOST_TILES }) })

    return
  }
  const total = tiles.length
  const done = await keepAll(ctx, tiles)
  const text = ctx.say('planner.keep.done', { done, total })
  ctx.toasts.push({ id: 'map.keep', severity: done === total ? 'success' : 'warning', text })
}

/**
 * Whether the map of the mission's area can be kept.
 *
 * @param ctx the context
 * @returns the availability
 */
function keepable(ctx: FlightContext): Availability {
  if (ctx.tiles.provider.value.allowOffline !== true) {
    return disabled('planner.keep.notAllowed')
  }

  return area(ctx).length === 0 ? disabled('plan.reason.empty') : ENABLED
}

/**
 * The commands of the map.
 *
 * @returns the commands
 */
function mapCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'map.use', labelKey: 'cmd.map.use', groupKey: GROUP,
      args: {
        map: {
          type: 'enum', labelKey: 'cmd.map.mapArg', options: PROVIDERS.map(({ id }) => (
            { value: id, labelKey: `planner.map.${id}` })),
        },
      },
      entries: ctx => PROVIDERS.map(({ id }) => (
        { id: 'map.use', args: { map: id }, label: ctx.say('cmd.map.useOf', { name: ctx.say(`planner.map.${id}`) }) })),
      isEnabled: () => ENABLED,
      run: (ctx, args) => {
        ctx.preferences.settings.mapSource.value = String(args.map)
      },
    },
    { id: 'map.keep', labelKey: 'cmd.map.keep', groupKey: GROUP, isEnabled: keepable, run: keepMap },
  ]
}

/**
 * Sets the password of Setup and Config.
 *
 * @returns the command
 */
function passwordCommand(): Command<FlightContext> {
  return {
    id: 'password.set', labelKey: 'cmd.password.set', buttonLabelKey: 'cmd.password.setButton', groupKey: GROUP, listed: false,
    args: { password: { type: 'string', labelKey: 'cmd.password.passwordArg', optional: true } },
    isEnabled: () => ENABLED,
    run: async (ctx, args) => {
      const password = String(args.password ?? '')
      ctx.preferences.settings.password.value = await sealed(password)
      const key = password === '' ? 'password.none' : 'password.set'
      ctx.toasts.push({ id: 'password', severity: 'success', text: ctx.say(key) })
    },
  }
}

/**
 * The commands of the settings.
 *
 * @param find finds a command by its id
 * @returns the commands
 */
export function settingsCommands(find: (id: string) => Command<FlightContext> | undefined): Command<FlightContext>[] {
  return [
    {
      id: 'settings.set', labelKey: 'cmd.settings.set', groupKey: GROUP, listed: false,
      args: {
        name: { type: 'string', labelKey: 'cmd.settings.nameArg' }, value: { type: 'string', labelKey: 'cmd.settings.valueArg' },
      },
      isEnabled: (_, args) => (isPreference(String(args.name), valueOf(args)) ? ENABLED : disabled('planner.notAValue')),
      run: (ctx, args) => {
        const { settings } = ctx.preferences
        settings[String(args.name) as keyof typeof settings].value = valueOf(args) as never
      },
    },
    {
      id: 'app.shortcuts', labelKey: 'cmd.app.shortcuts', groupKey: GROUP, isEnabled: () => ENABLED,
      run: ctx => ctx.go('config', PAGE),
    },
    {
      id: 'voice.toggle', labelKey: 'cmd.voice.toggle', groupKey: GROUP, isEnabled: () => ENABLED,
      run: ({ preferences: { settings: { voice } } }) => {
        voice.value = !voice.value
      },
    },
    passwordCommand(),
    ...mapCommands(),
    ...keyCommands(find),
  ]
}
