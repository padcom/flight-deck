// What the palette lists, and in what order (docs/ELECTRON-UI.md, "What the palette lists"):
// 1. recently used entries, the one used last first (commands and parameters; dangerous commands never promoted);
// 2. the other commands, by their popularity weight, then by label;
// 3. parameters (a provider's entries), only once at least two characters are typed, starred first, then by how well they
//    match, and never more than `PROVIDED_MAX`.
// With a query, how well a row matches comes first (the label starts with it, a word starts with it, it contains it, a
// keyword or the group or the detail matches, the label has the letters typed in their order: calcomp,
// Calibrate compass); within the same quality the order above applies. Unavailable commands stay in their place with the reason.
import { fuzzyCost } from '@flight-deck/fuzzy'
import type { Args, Availability, Command, Entry } from './command'
import { type RecentEntry, entryKey } from './recent'
import type { CommandRegistry } from './registry'

/** The most entries a provider adds. */
export const PROVIDED_MAX = 8

/** The shortest query a provider is asked for. */
export const PROVIDED_MIN_QUERY = 2

/** A source of palette entries that are not a fixed list: the parameters. */
export interface PaletteProvider {
  /** The command its entries run (`params.select`). */
  readonly commandId: string
  /** Its entries for a query, best first (starred ones first). */
  search(query: string): Entry[]
  /** The entry of a recently used one, or null when it no longer exists (a parameter this firmware doesn't have). */
  resolve(args: Args): Entry | null
}

/** One row of the palette. */
export interface PaletteRow {
  /** The command's id. */
  id: string
  /** Its arguments. */
  args: Args
  /** The label shown. */
  label: string
  /** A line under it. */
  detail?: string
  /** Whether the user starred what it names. */
  starred?: boolean
  /** Its group, shown. */
  group: string
  /** Whether it may run now, and if not, why. */
  availability: Availability
  /** Whether it is in the recent list. */
  recent: boolean
  /** A stable key for the list. */
  key: string
}

/** What the palette is made from. */
export interface PaletteSource<C> {
  /** The commands. */
  registry: CommandRegistry<C>
  /** The context, for the commands' entries. */
  context: C
  /** The recently used entries, the one used last first. */
  recent: readonly RecentEntry[]
  /** The providers (parameters). */
  providers?: readonly PaletteProvider[]
  /** A message of the interface. */
  say(key: string): string
}

/** A row with what it is ranked by. */
interface Candidate {
  row: PaletteRow
  command: Command<unknown>
  texts: { labels: string[], others: string[] }
  /** Its place in the recent list, or Infinity. */
  recency: number
}

/**
 * Text without case and accents, for comparing.
 *
 * @param text any text
 * @returns it folded
 */
export function fold(text: string): string {
  return text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()
}

/**
 * The words of a query.
 *
 * @param query the folded query
 * @returns its words
 */
function tokensOf(query: string): string[] {
  return query.split(/[\s_.]+/u).filter(token => token !== '')
}

/** How well a row matches: lower is better. */
const RANK = { starts: 0, word: 1, contains: 2, other: 3, fuzzy: 4 } as const

/**
 * Whether a word of the text starts with the token.
 *
 * @param text a folded text
 * @param token a folded word of the query
 * @returns true when one does
 */
function startsAWord(text: string, token: string): boolean {
  return text.split(/[\s_]+/u).some(word => word.startsWith(token))
}

/**
 * How well the labels alone match a query.
 *
 * @param labels the folded labels
 * @param query the folded query, its spaces made one
 * @param tokens the query's words
 * @returns the rank, or null when a word isn't in a label
 */
function rankInLabels(labels: string[], query: string, tokens: string[]): number | null {
  if (labels.some(label => label.startsWith(query))) {
    return RANK.starts
  }
  if (labels.some(label => tokens.every(token => startsAWord(label, token)))) {
    return RANK.word
  }

  return labels.some(label => tokens.every(token => label.includes(token))) ? RANK.contains : null
}

/**
 * How well the labels match a query by its letters in their order.
 *
 * @param labels the folded labels
 * @param query the query
 * @returns the rank, or null when none does
 */
function fuzzyRank(labels: string[], query: string): number | null {
  const cost = Math.min(...labels.map(label => fuzzyCost(query, label) ?? Infinity))

  return cost === Infinity ? null : RANK.fuzzy + cost
}

/**
 * The rows in order: the commands that match, those that do so only by their letters among the provider's entries, each before
 * the first entry that matches worse.
 *
 * @param ranked the commands with their ranks, best first
 * @param provided the provider's entries, in its order
 * @param query the query
 * @returns the rows
 */
function merged(ranked: { c: Candidate, rank: number }[], provided: Candidate[], query: string): Candidate[] {
  const rest = [...ranked]
  const rows = provided.flatMap(entry => {
    const rank = fuzzyRank(entry.texts.labels, query) ?? Infinity
    const worse = rest.findIndex(hit => hit.rank >= RANK.fuzzy && hit.rank > rank)

    return [...rest.splice(0, worse < 0 ? rest.length : worse).map(hit => hit.c), entry]
  })

  return [...rows, ...rest.map(hit => hit.c)]
}

/**
 * How well a row matches a query.
 *
 * @param texts what it can be found by
 * @param query the folded query, its spaces made one
 * @param tokens the query's words
 * @returns the rank, or null when it doesn't match
 */
function rankOf(texts: Candidate['texts'], query: string, tokens: string[]): number | null {
  const inLabel = rankInLabels(texts.labels, query, tokens)
  if (inLabel !== null) {
    return inLabel
  }
  const everywhere = [...texts.labels, ...texts.others]

  return tokens.every(token => everywhere.some(text => text.includes(token))) ? RANK.other : fuzzyRank(texts.labels, query)
}

/**
 * The palette entries of a command: its own fixed-argument entries, or one row for itself.
 *
 * @param command the command
 * @param source what the palette is made from
 * @returns the entries
 */
function entriesOf<C>(command: Command<C>, source: PaletteSource<C>): Entry[] {
  const own: Entry = { id: command.id, args: {}, label: source.say(command.labelKey) }

  return command.entries ? [...command.entries(source.context)] : [own]
}

/**
 * An entry's place in the recent list; a dangerous command is never promoted.
 *
 * @param entry the entry
 * @param command its command
 * @param recent the recent list
 * @returns its place, or Infinity
 */
function recencyOf(entry: Entry, command: Command<unknown>, recent: readonly RecentEntry[]): number {
  const key = entryKey(entry)
  const at = command.dangerous === true ? -1 : recent.findIndex(r => entryKey(r) === key)

  return at < 0 ? Infinity : at
}

/**
 * The candidate of an entry.
 *
 * @param entry the entry
 * @param command its command
 * @param source what the palette is made from
 * @returns the candidate
 */
function candidate<C>(entry: Entry, command: Command<C>, source: PaletteSource<C>): Candidate {
  const recency = recencyOf(entry, command as Command<unknown>, source.recent)
  const group = source.say(command.groupKey)
  const availability = source.registry.availability(entry.id, entry.args)!
  const row: PaletteRow = { ...entry, group, key: entryKey(entry), recent: recency !== Infinity, availability }
  const keywords = (command.keywordKeys ?? []).map(k => source.say(k))
  const texts = { labels: [fold(entry.label)], others: [group, entry.detail ?? '', ...keywords].map(fold) }

  return { row, command: command as Command<unknown>, texts, recency }
}

/**
 * The commands' candidates, and the recently used provider entries that still exist.
 *
 * @param source what the palette is made from
 * @returns the candidates
 */
function fixedCandidates<C>(source: PaletteSource<C>): Candidate[] {
  const commands = source.registry.list().filter(command => command.listed !== false)
  const own = commands.flatMap(command => entriesOf(command, source).map(entry => candidate(entry, command, source)))
  const recentProvided = (source.providers ?? []).flatMap(provider => source.recent
    .filter(r => r.id === provider.commandId)
    .map(r => provider.resolve(r.args))
    .filter(entry => entry !== null)
    .map(entry => candidate(entry, source.registry.get(provider.commandId)!, source)))

  return [...own, ...recentProvided]
}

/**
 * The providers' candidates for a query (none for a short one), less those already among the recent ones.
 *
 * @param source what the palette is made from
 * @param query the query
 * @param taken the keys already listed
 * @returns the candidates
 */
function providedCandidates<C>(source: PaletteSource<C>, query: string, taken: Set<string>): Candidate[] {
  if (query.trim().length < PROVIDED_MIN_QUERY) {
    return []
  }

  return (source.providers ?? []).flatMap(provider => provider.search(query)
    .filter(entry => !taken.has(entryKey(entry)))
    .slice(0, PROVIDED_MAX)
    .map(entry => candidate(entry, source.registry.get(provider.commandId)!, source)))
}

/**
 * A candidate's popularity weight.
 *
 * @param c the candidate
 * @returns the weight (0 when it has none)
 */
function weightOf(c: Candidate): number {
  return c.command.weight ?? 0
}

/**
 * The order of commands: recent first, then by weight, then by label.
 *
 * @param a a candidate
 * @param b another
 * @returns the comparison
 */
function preferred(a: Candidate, b: Candidate): number {
  const byRecency = Math.min(a.recency, 1e9) - Math.min(b.recency, 1e9)

  return byRecency || weightOf(b) - weightOf(a) || a.row.label.localeCompare(b.row.label, 'en')
}

/**
 * The rows of the palette for a query, in order.
 *
 * @param source what the palette is made from
 * @param query what the user typed
 * @returns the rows
 */
export function paletteRows<C>(source: PaletteSource<C>, query: string): PaletteRow[] {
  const fixed = fixedCandidates(source)
  const provided = providedCandidates(source, query, new Set(fixed.map(c => c.row.key)))
  const tokens = tokensOf(fold(query))
  if (tokens.length === 0) {
    return [...fixed.toSorted(preferred), ...provided].map(c => c.row)
  }
  const typed = tokens.join(' ')

  // A provider has matched its entries already, in its own order (starred first): they keep it, below every command but
  // those that match by their letters alone.
  const ranked = fixed
    .map(c => ({ c, rank: rankOf(c.texts, typed, tokens) }))
    .filter((hit): hit is { c: Candidate, rank: number } => hit.rank !== null)
    .toSorted((a, b) => a.rank - b.rank || preferred(a.c, b.c))

  return merged(ranked, provided, typed).map(c => c.row)
}
