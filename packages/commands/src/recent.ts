// The recently used entries: a persistent LRU list of at most `RECENT_MAX` command ids with their arguments, the one used
// last first (Drone Configurator's useCommandUsage, extended with arguments, so a parameter picked in the palette is
// `params.select { name }`). The application stores the text `serializeRecent` makes in the user's settings; reading is
// guarded, so a missing or damaged entry is an empty list.
import type { Args } from './command'

/** How many entries are remembered. */
export const RECENT_MAX = 20

/** A command used, with its arguments. */
export interface RecentEntry {
  /** The command's id. */
  id: string
  /** Its arguments. */
  args: Args
}

/**
 * A stable key of an entry: its id and its arguments in name order.
 *
 * @param entry the entry
 * @returns the key
 */
export function entryKey(entry: RecentEntry): string {
  const args = Object.keys(entry.args).sort().map(name => [name, entry.args[name]])

  return `${entry.id} ${JSON.stringify(args)}`
}

/**
 * Whether a value is an argument value.
 *
 * @param value the value
 * @returns true for text, numbers and booleans
 */
function isArgValue(value: unknown): value is string | number | boolean {
  return ['string', 'number', 'boolean'].includes(typeof value)
}

/**
 * The arguments of a stored entry, or a value that fails the check when there are none.
 *
 * @param v the entry
 * @returns its arguments
 */
function argsOf(v: Partial<RecentEntry>): object {
  return typeof v.args === 'object' && v.args !== null ? v.args : { missing: [] }
}

/**
 * Whether a stored value is an entry.
 *
 * @param value the value
 * @returns true when it has an id and arguments of the right kinds
 */
function isEntry(value: unknown): value is RecentEntry {
  const v = (typeof value === 'object' ? value : null) as Partial<RecentEntry> | null

  return typeof v?.id === 'string' && Object.values(argsOf(v)).every(isArgValue)
}

/**
 * The entries in a settings value.
 *
 * @param text what the settings hold, if anything
 * @returns the entries, the one used last first (none for a missing or damaged value)
 */
export function parseRecent(text: string | undefined): RecentEntry[] {
  try {
    const parsed: unknown = JSON.parse(text ?? '[]')

    return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

/**
 * The entries as a settings value.
 *
 * @param entries the entries
 * @returns the text
 */
export function serializeRecent(entries: readonly RecentEntry[]): string {
  return JSON.stringify(entries)
}

/**
 * The list with an entry put first (and taken out where it was), at most `RECENT_MAX` long.
 *
 * @param entries the list, the one used last first
 * @param used the entry used now
 * @returns the new list
 */
export function withUsed(entries: readonly RecentEntry[], used: RecentEntry): RecentEntry[] {
  const key = entryKey(used)

  return [used, ...entries.filter(other => entryKey(other) !== key)].slice(0, RECENT_MAX)
}
