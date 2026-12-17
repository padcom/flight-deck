// The commands of the Actions view's layout: its page, its groups (added, named, moved, taken out) and their actions (added from
// the commands, moved within a group or to another, taken out), and the first layout put back.
import {
  type Args, type ArgsSchema, type Availability, type Command, ENABLED, disabled, validateArgs,
} from '@flight-deck/commands'
import { type ModeFamily, modeFamilyOf } from '@flight-deck/contract'
import { DEFAULT_GROUPS, type ActionGroup, type ActionItem, isArgs } from '../flight/actionsLayout'
import type { FlightContext } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.view'

/** The page the layout is changed on. */
export const ACTIONS_PAGE = 'config.actions'

/** A vehicle's MAV_TYPE when none is heard: a quadrotor's. */
const QUADROTOR = 2

/** The argument that names a group. */
const GROUP_ARGS: ArgsSchema = { group: { type: 'string', labelKey: 'cmd.actions.groupArg' } }

/** A group's name: some words. */
const TITLE_ARGS: ArgsSchema = { title: { type: 'string', labelKey: 'cmd.actions.titleArg', pattern: '\\S' } }

/** A place in a list. */
const AT = { type: 'number', labelKey: 'cmd.actions.atArg', integer: true, min: 0 } as const

/**
 * A group of the layout.
 *
 * @param ctx the context
 * @param id its id
 * @returns it, or undefined when there is none of the id
 */
function groupOf(ctx: FlightContext, id: unknown): ActionGroup | undefined {
  return ctx.actions.groups.value.find(group => group.id === id)
}

/**
 * Whether a group is there.
 *
 * @param ctx the context
 * @param args the arguments, its id in `group`
 * @returns the availability
 */
function hasGroup(ctx: FlightContext, args: Args): Availability {
  return groupOf(ctx, args.group) === undefined ? disabled('flight.actionsLayout.noGroup') : ENABLED
}

/**
 * Whether an action of a group is there.
 *
 * @param ctx the context
 * @param args the arguments: the group, and the action's place in `at`
 * @returns the availability
 */
function hasItem(ctx: FlightContext, args: Args): Availability {
  const item = groupOf(ctx, args.group)?.items[Number(args.at)]

  return item === undefined ? disabled('flight.actionsLayout.noAction') : ENABLED
}

/**
 * The fixed arguments of an action: a JSON object of texts, numbers and yes or no.
 *
 * @param text the JSON (none: no arguments)
 * @returns them, or undefined when the text is not such an object
 */
export function argsOf(text: unknown): Args | undefined {
  try {
    const args: unknown = JSON.parse(String(text ?? '{}'))

    return isArgs(args) ? args : undefined
  } catch {
    return undefined
  }
}

/**
 * The kind of the vehicle there is, whose flight modes are offered.
 *
 * @param ctx the context
 * @returns its kind
 */
function familyOf(ctx: FlightContext): ModeFamily {
  return modeFamilyOf(ctx.vehicle.state.value.heartbeat?.type ?? QUADROTOR)
}

/**
 * The action a command and its arguments make: a flight mode's is for the vehicles of the one connected, whose modes it names.
 *
 * @param ctx the context
 * @param command the command
 * @param args its fixed arguments
 * @returns the action
 */
function itemOf(ctx: FlightContext, command: string, args: Args): ActionItem {
  if (Object.keys(args).length === 0) {
    return { command }
  }

  return command === 'vehicle.mode' ? { command, args, family: familyOf(ctx) } : { command, args }
}

/**
 * The action the arguments of `actions.add` and `actions.change` say.
 *
 * @param ctx the context
 * @param args the arguments: the command, its fixed arguments as JSON, and the button's name
 * @returns the action
 */
function namedItem(ctx: FlightContext, args: Args): ActionItem {
  const label = String(args.label ?? '').trim()

  return { ...itemOf(ctx, String(args.command), argsOf(args.args)!), ...label === '' ? {} : { label } }
}

/** The arguments that say an action. */
const ITEM_ARGS: ArgsSchema = {
  command: { type: 'string', labelKey: 'cmd.actions.commandArg' },
  args: { type: 'string', labelKey: 'cmd.actions.argsArg', optional: true },
  label: { type: 'string', labelKey: 'cmd.actions.labelArg', optional: true },
}

/**
 * The commands of the groups.
 *
 * @returns the commands (`actions.group.add` is to be registered as a pair)
 */
function groupCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const add: Command<FlightContext> = {
    id: 'actions.group.add', labelKey: 'cmd.actions.groupAdd', buttonLabelKey: 'cmd.actions.groupAddButton', groupKey: GROUP,
    icon: 'plus', args: TITLE_ARGS, isEnabled: () => ENABLED,
    run: (ctx, args) => ctx.actions.addGroup(String(args.title).trim()),
  }
  const commands: Command<FlightContext>[] = [{
    id: 'actions.group.rename', labelKey: 'cmd.actions.groupRename', groupKey: GROUP, listed: false,
    args: { ...GROUP_ARGS, ...TITLE_ARGS }, isEnabled: hasGroup,
    run: (ctx, args) => ctx.actions.renameGroup(String(args.group), String(args.title).trim()),
  }, {
    id: 'actions.group.remove', labelKey: 'cmd.actions.groupRemove', groupKey: GROUP, listed: false, icon: 'trash',
    args: GROUP_ARGS, isEnabled: hasGroup,
    confirmation: (ctx, args) => (groupOf(ctx, args.group)?.items.length
      ? { titleKey: 'flight.actionsLayout.removeTitle', bodyKey: 'flight.actionsLayout.removeBody' }
      : null),
    run: (ctx, args) => ctx.actions.removeGroup(String(args.group)),
  }, {
    id: 'actions.group.move', labelKey: 'cmd.actions.groupMove', groupKey: GROUP, listed: false,
    args: { ...GROUP_ARGS, to: AT }, isEnabled: hasGroup,
    run: (ctx, args) => ctx.actions.moveGroup(String(args.group), Number(args.to)),
  }]

  return { commands, pairs: [add] }
}

/**
 * Whether an action may run a command with fixed arguments: they are the command's (none: its own button).
 *
 * @param command the command, if there is one
 * @param args the arguments, if they are some
 * @returns true when it may
 */
function fits(command: Command<FlightContext> | undefined, args: Args | undefined): boolean {
  if (command === undefined || args === undefined) {
    return false
  }

  return Object.keys(args).length === 0 || validateArgs(command.args, args).length === 0
}

/**
 * The commands of the actions in the groups.
 *
 * @param find finds a command by its id
 * @returns the commands
 */
function itemCommands(find: (id: string) => Command<FlightContext> | undefined): Command<FlightContext>[] {
  const sound = (args: Args): boolean => fits(find(String(args.command)), argsOf(args.args))
  const unknown = disabled('flight.actionsLayout.noCommand')
  const addable = (ctx: FlightContext, args: Args): Availability => (sound(args) ? hasGroup(ctx, args) : unknown)

  return [{
    id: 'actions.add', labelKey: 'cmd.actions.add', groupKey: GROUP, listed: false, isEnabled: addable,
    args: { ...GROUP_ARGS, ...ITEM_ARGS },
    run: (ctx, args) => ctx.actions.add(String(args.group), namedItem(ctx, args)),
  }, {
    id: 'actions.change', labelKey: 'cmd.actions.change', groupKey: GROUP, listed: false,
    args: { ...GROUP_ARGS, at: AT, ...ITEM_ARGS },
    isEnabled: (ctx, args) => (sound(args) ? hasItem(ctx, args) : unknown),
    run: (ctx, args) => ctx.actions.change(String(args.group), Number(args.at), namedItem(ctx, args)),
  }, {
    id: 'actions.remove', labelKey: 'cmd.actions.remove', groupKey: GROUP, listed: false, icon: 'trash',
    args: { ...GROUP_ARGS, at: AT }, isEnabled: hasItem,
    run: (ctx, args) => ctx.actions.remove(String(args.group), Number(args.at)),
  }, {
    id: 'actions.move', labelKey: 'cmd.actions.move', groupKey: GROUP, listed: false,
    args: { ...GROUP_ARGS, at: AT, to: { type: 'string', labelKey: 'cmd.actions.toArg' }, toAt: AT },
    isEnabled: (ctx, args) => (hasItem(ctx, args).enabled ? hasGroup(ctx, { group: args.to! }) : hasItem(ctx, args)),
    run: (ctx, args) => ctx.actions.move(
      { group: String(args.group), at: Number(args.at) }, { group: String(args.to), at: Number(args.toAt) },
    ),
  }]
}

/**
 * The commands of the Actions view's layout.
 *
 * @param find finds a command by its id
 * @returns the commands (`actions.group.add` is to be registered as a pair)
 */
export function actionsTabCommands(
  find: (id: string) => Command<FlightContext> | undefined,
): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const groups = groupCommands()
  const unchanged = (ctx: FlightContext) => JSON.stringify(ctx.actions.groups.value) === JSON.stringify(DEFAULT_GROUPS)

  return {
    commands: [{
      id: 'actions.configure', labelKey: 'cmd.actions.configure', groupKey: GROUP, icon: 'gear', weight: 30,
      isEnabled: () => ENABLED, run: ctx => ctx.go('config', ACTIONS_PAGE),
    }, {
      id: 'actions.reset', labelKey: 'cmd.actions.reset', groupKey: GROUP, icon: 'refresh', dangerous: true,
      confirmation: () => ({ titleKey: 'flight.actionsLayout.resetTitle', bodyKey: 'flight.actionsLayout.resetBody' }),
      isEnabled: ctx => (unchanged(ctx) ? disabled('flight.actionsLayout.unchanged') : ENABLED),
      run: ctx => ctx.actions.reset(),
    }, ...groups.commands, ...itemCommands(find)],
    pairs: groups.pairs,
  }
}
