// What the dialog of an action of the Actions view edits: the command it runs with its values (an asking command's real one),
// the asking command, if there is one, and whether the action asks each time or always runs with the same values. Pure.
import type { Args, ArgsSchema, Command } from '@flight-deck/commands'
import { isChooser } from '../flight/actionLabels'
import type { ActionItem } from '../flight/actionsLayout'

/** The end of an asking command's id. */
const ASK = '.ask'

/** An action as its dialog edits it. */
export interface ActionEdit {
  /** The command it runs with values: the asking command's real one. */
  real: string
  /** The command that asks for them, or null when there is none. */
  asking: string | null
  /** Their schema (none: the action takes no values). */
  schema: ArgsSchema
  /** Whether it asks for its values each time it is pressed. */
  askEach: boolean
  /** The values its fields start from. */
  prefill: Args
}

/**
 * The command that runs with values: an asking command's real one.
 *
 * @param command the action's command
 * @returns it
 */
const realOf = (command: string): string => (command.endsWith(ASK) ? command.slice(0, -ASK.length) : command)

/**
 * The schema of the values an action may be given: none for the chooser of the vehicle's modes.
 *
 * @param item the action
 * @param command the command that takes them, if there is one
 * @returns it
 */
function schemaOf(item: ActionItem, command: Command<unknown> | undefined): ArgsSchema {
  return isChooser(item) ? {} : command?.args ?? {}
}

/**
 * An action as its dialog edits it.
 *
 * @param item the action
 * @param find finds a command by its id
 * @returns it
 */
export function editOf(item: ActionItem, find: (id: string) => Command<unknown> | undefined): ActionEdit {
  const real = realOf(item.command)
  const asking = find(`${real}${ASK}`) === undefined ? null : `${real}${ASK}`

  return { real, asking, schema: schemaOf(item, find(real)), askEach: item.command.endsWith(ASK), prefill: item.args ?? {} }
}

/**
 * Whether an action takes values.
 *
 * @param edit the action
 * @returns true when it does
 */
export const takesValues = (edit: ActionEdit): boolean => Object.keys(edit.schema).length > 0

/** The values of the dialog's fields, and what is wrong with them. */
export interface FieldsNow {
  /** The values. */
  args: Args
  /** Their problems, by argument. */
  problems: Readonly<Record<string, unknown>>
}

/**
 * The real command with the values of the fields, once they are right.
 *
 * @param edit the action
 * @param fields the values of the fields, if they are drawn
 * @returns them, or null
 */
function fixedValues(edit: ActionEdit, fields: FieldsNow | null): { command: string, args: Args } | null {
  return fields !== null && Object.keys(fields.problems).length === 0 ? { command: edit.real, args: fields.args } : null
}

/**
 * The command and the values an action is to have.
 *
 * @param edit the action
 * @param item it as it was
 * @param askEach whether it is to ask each time
 * @param fields the values of the fields, if they are drawn
 * @returns them, or null while the values are not right
 */
export function editedAction(
  edit: ActionEdit, item: ActionItem, askEach: boolean, fields: FieldsNow | null,
): { command: string, args: Args } | null {
  if (!takesValues(edit)) {
    return { command: item.command, args: edit.prefill }
  }
  if (askEach && edit.asking !== null) {
    return { command: edit.asking, args: {} }
  }

  return fixedValues(edit, fields)
}
