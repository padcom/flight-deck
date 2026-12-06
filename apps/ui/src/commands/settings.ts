// The commands of the settings (Mission Planner's Planner page): change one, and the keyboard shortcuts.
import {
  type Args, type ArgsSchema, type Availability, type Command, ENABLED, bindingProblem, disabled,
} from '@flight-deck/commands'
import { isPreference } from '../preferences'
import { type KeyChange, type Slot, readChanges } from '../shortcuts'
import type { FlightContext } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.app'

/** The page of the settings. */
const PAGE = 'config.planner'

/** What names a shortcut: the command, its arguments (as JSON) and its scope. */
const SLOT_ARGS: ArgsSchema = {
  id: { type: 'string', labelKey: 'cmd.keys.idArg' }, args: { type: 'string', labelKey: 'cmd.keys.argsArg' },
  scope: { type: 'string', labelKey: 'cmd.keys.scopeArg' },
}

/** The numbers a setting may be: text that is one becomes it. */
const WHOLE = /^\d+$/u

/**
 * A setting's value, of the argument that says it.
 *
 * @param value the argument
 * @returns a number or yes or no when it is one, else the text
 */
function valueOf(value: Args[string] | undefined): unknown {
  const text = String(value)
  if (text === 'true' || text === 'false') {
    return text === 'true'
  }

  return WHOLE.test(text) ? Number(text) : text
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
      isEnabled: (_, args) => (isPreference(String(args.name), valueOf(args.value)) ? ENABLED : disabled('planner.notAValue')),
      run: (ctx, args) => {
        const { settings } = ctx.preferences
        settings[String(args.name) as keyof typeof settings].value = valueOf(args.value) as never
      },
    },
    {
      id: 'app.shortcuts', labelKey: 'cmd.app.shortcuts', groupKey: GROUP, isEnabled: () => ENABLED,
      run: ctx => {
        ctx.page.value = PAGE
        ctx.screen.value = 'config'
      },
    },
    ...keyCommands(find),
  ]
}
