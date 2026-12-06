// The rows of the list of keyboard shortcuts: one for each shortcut there is, and one for each command that has none. Pure.
import { type Args, type Binding, type Command, GLOBAL, entryKey } from '@flight-deck/commands'
import type { Slot } from '../shortcuts'

/** A row of the list. */
export interface ShortcutRow extends Slot {
  /** What tells it from the others. */
  key: string
  /** What it does. */
  label: string
  /** Its keys ('' for none). */
  chord: string
}

/** What rows are made from. */
export interface RowParts<C> {
  /** The commands. */
  commands: readonly Command<C>[]
  /** The shortcuts. */
  bindings: readonly Binding[]
  /** The context the commands run in. */
  context: C
  /** A message of the interface. */
  say: (key: string) => string
}

/**
 * The things that can have a shortcut: the commands the palette lists, those with rows of their own as those.
 *
 * @param parts the commands
 * @returns their slots and labels
 */
function slotsOf<C>(parts: RowParts<C>): (Slot & { label: string })[] {
  return parts.commands.filter(command => command.listed !== false).flatMap(command => {
    const entries = command.entries?.(parts.context)

    return entries === undefined
      ? [{ id: command.id, args: {}, scope: GLOBAL, label: parts.say(command.labelKey) }]
      : entries.map(({ id, args, label }) => ({ id, args, scope: GLOBAL, label }))
  })
}

/**
 * The words of a shortcut's command.
 *
 * @param parts the commands
 * @param id the command
 * @param args its arguments
 * @returns the words
 */
function labelOf<C>(parts: RowParts<C>, id: string, args: Args): string {
  const command = parts.commands.find(one => one.id === id)
  if (command === undefined) {
    return id
  }
  const entry = command.entries?.(parts.context).find(one => entryKey(one) === entryKey({ id, args }))

  return entry === undefined ? parts.say(command.labelKey) : entry.label
}

/**
 * The rows of the list, by their words.
 *
 * @param parts the commands and the shortcuts
 * @param query what is searched for, in the words or the keys
 * @returns the rows
 */
export function shortcutRows<C>(parts: RowParts<C>, query: string): ShortcutRow[] {
  const bound = new Set(parts.bindings.map(entryKey))
  const rows = [
    ...parts.bindings.map(b => ({ ...b, label: labelOf(parts, b.id, b.args) })),
    ...slotsOf(parts).filter(slot => !bound.has(entryKey(slot))).map(slot => ({ ...slot, chord: '' })),
  ]
  const text = query.trim().toLowerCase()

  return rows.filter(row => `${row.label} ${row.chord}`.toLowerCase().includes(text))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'))
    .map(row => ({ ...row, key: `${entryKey(row)} ${row.scope}` }))
}
