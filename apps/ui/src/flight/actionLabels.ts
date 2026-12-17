// What the Actions view and its page call an action: a flight mode by its name, another palette entry by its row's words, a
// command by its own; and which actions are for the vehicle there is.
import type { Args, Command, Entry } from '@flight-deck/commands'
import { modeFamilyOf } from '@flight-deck/contract'
import type { FlightContext } from '../commands/context'
import { modesOf } from '../commands/vehicle'
import type { ActionItem } from './actionsLayout'

/** A vehicle's MAV_TYPE when none is heard: a quadrotor's. */
const QUADROTOR = 2

/** What the words are found with. */
export interface LabelSource extends Pick<FlightContext, 'vehicle' | 'say'> {
  /** The commands' context, for their palette entries. */
  context: unknown
  /** Finds a command by its id. */
  find(id: string): Command<unknown> | undefined
}

/**
 * Whether two sets of arguments are the same.
 *
 * @param a one
 * @param b the other
 * @returns true when they are
 */
const same = (a: Args, b: Args): boolean => Object.keys({ ...a, ...b }).every(key => a[key] === b[key])

/**
 * The palette's rows of a command.
 *
 * @param command the command, if there is one
 * @param context the commands' context
 * @returns its rows (none for one that has no rows of its own)
 */
function entriesOf(command: Command<unknown> | undefined, context: unknown): readonly Entry[] {
  return command?.entries?.(context) ?? []
}

/**
 * The words of an action with fixed arguments: a flight mode's name, or its row's words in the palette.
 *
 * @param item the action
 * @param args its arguments
 * @param source what they are found with
 * @returns them, or undefined when nothing says them
 */
function argsLabel(item: ActionItem, args: Args, source: LabelSource): string | undefined {
  const rows = item.command === 'vehicle.mode'
    ? modesOf(source).map(({ value, label }) => ({ args: { mode: value }, label }))
    : entriesOf(source.find(item.command), source.context)

  return rows.find(row => same(row.args, args))?.label
}

/**
 * The words of a command.
 *
 * @param id the command
 * @param source what they are found with
 * @param button whether they are a button's (its shorter words, when it has some)
 * @returns them, or the id of a command there is not
 */
function commandLabel(id: string, source: LabelSource, button: boolean): string {
  const command = source.find(id)
  if (command === undefined) {
    return id
  }

  return source.say(button ? command.buttonLabelKey ?? command.labelKey : command.labelKey)
}

/**
 * The words of an action with fixed arguments, if anything says them.
 *
 * @param item the action
 * @param source what they are found with
 * @returns them
 */
export function ownLabel(item: ActionItem, source: LabelSource): string | undefined {
  return item.args === undefined ? undefined : argsLabel(item, item.args, source)
}

/**
 * Whether an action is the chooser of the vehicle's modes: `vehicle.mode` without a mode.
 *
 * @param item the action
 * @returns true when it is
 */
export const isChooser = (item: ActionItem): boolean => item.command === 'vehicle.mode' && item.args === undefined

/**
 * The words of an action's button: the name the user gave it, else its own for one with fixed arguments, else the command's.
 *
 * @param item the action
 * @param source what they are found with
 * @returns them
 */
export function buttonLabel(item: ActionItem, source: LabelSource): string {
  return item.label ?? ownLabel(item, source) ?? commandLabel(item.command, source, true)
}

/**
 * The words of an action in a list: the name the user gave it, else its own, else the command's name.
 *
 * @param item the action
 * @param source what they are found with
 * @returns them
 */
export function listLabel(item: ActionItem, source: LabelSource): string {
  const own = item.label ?? (isChooser(item) ? source.say('flight.actionsLayout.modeChooser') : ownLabel(item, source))

  return own ?? commandLabel(item.command, source, false)
}

/**
 * An action without the name the user gave it.
 *
 * @param item the action
 * @returns it, unnamed
 */
export function unnamed(item: ActionItem): ActionItem {
  const rest = { ...item }
  delete rest.label

  return rest
}

/**
 * Whether an action is for the vehicle there is (one of a kind of vehicle is shown only for that kind).
 *
 * @param item the action
 * @param context the context
 * @returns true when it is
 */
export function isForVehicle(item: ActionItem, context: Pick<FlightContext, 'vehicle'>): boolean {
  return item.family === undefined
    || modeFamilyOf(context.vehicle.state.value.heartbeat?.type ?? QUADROTOR) === item.family
}
