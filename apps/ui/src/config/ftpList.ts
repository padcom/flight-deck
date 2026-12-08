// What Mission Planner's MAVFtp shows: the tree of the directories, and the list of what is in one, in the order chosen. Pure.
import type { FtpEntryInfo } from '@flight-deck/contract'
import { type Folders, within } from '../backend/ftp'

/** Where the tree starts: the card, and ArduPilot's own directories. */
export const ROOTS = ['/', '@SYS', '@ROMFS', '@MISSION'] as const

/** The columns of the list. */
export const COLUMNS = ['name', 'type', 'size', 'time'] as const

/** A column of the list. */
export type Column = (typeof COLUMNS)[number]

/** The order of the list. */
export interface Order {
  /** By which column. */
  column: Column
  /** Whether the last is first. */
  down: boolean
}

/** A directory in the tree. */
export interface TreeRow {
  /** Its path. */
  path: string
  /** Its name. */
  name: string
  /** How deep it is, from 0. */
  depth: number
  /** Whether it is open; null for one with no directories in it, or not listed yet. */
  open: boolean | null
}

/** What the tree is made of: the directories listed, and the paths of those that are folded. */
interface Tree {
  /** The directories. */
  folders: Folders
  /** The folded. */
  folded: ReadonlySet<string>
}

/**
 * A directory's row, and those of what is in it.
 *
 * @param tree the tree
 * @param path its path
 * @param name its name
 * @param depth how deep it is
 * @returns the rows
 */
function rowsFrom(tree: Tree, path: string, name: string, depth: number): TreeRow[] {
  const inside = tree.folders.get(path) ?? []
  const open = inside.length === 0 ? null : !tree.folded.has(path)
  const under = open === true ? inside.flatMap(child => rowsFrom(tree, within(path, child), child, depth + 1)) : []

  return [{ path, name, depth, open }, ...under]
}

/**
 * The rows of the tree, from the top. ArduPilot's own directories are roots unless the card's list has them.
 *
 * @param tree the tree
 * @returns the rows
 */
export function treeRows(tree: Tree): TreeRow[] {
  const inside = tree.folders.get('/') ?? []

  return ROOTS.filter(root => !inside.includes(root)).flatMap(root => rowsFrom(tree, root, root, 0))
}

/** How two things in the list are compared, by column. */
const NAMES = new Intl.Collator('en', { numeric: true })
const COMPARE: Readonly<Record<Column, (a: FtpEntryInfo, b: FtpEntryInfo) => number>> = {
  name: (a, b) => NAMES.compare(a.name, b.name),
  type: (a, b) => Number(b.directory) - Number(a.directory),
  size: (a, b) => a.size - b.size,
  time: (a, b) => (a.time ?? 0) - (b.time ?? 0),
}

/**
 * The list in the order chosen; directories come before files, unless the order is by type.
 *
 * @param entries what is in the directory
 * @param order the order
 * @returns them in order
 */
export function sorted(entries: readonly FtpEntryInfo[], order: Order): FtpEntryInfo[] {
  const sign = order.down ? -1 : 1
  const kinds = order.column === 'type' ? () => 0 : COMPARE.type

  return [...entries].sort((a, b) => kinds(a, b) || sign * COMPARE[order.column](a, b))
}

/**
 * The order once a column's heading is pressed: by it, or the other way round.
 *
 * @param order the order
 * @param column the column
 * @returns the new order
 */
export function pressed(order: Order, column: Column): Order {
  return { column, down: order.column === column && !order.down }
}

/** How something in the list is pressed. */
export interface Press {
  /** With the key that adds to what is chosen (Ctrl, or Command on a Mac). */
  add: boolean
  /** With Shift: all up to it. */
  range: boolean
  /** For the menu of the right button, which is about all that is chosen. */
  menu: boolean
}

/**
 * All in the list from one to another.
 *
 * @param list the list
 * @param from the one (none: the other alone)
 * @param to the other
 * @returns them, the one first
 */
function between(list: readonly FtpEntryInfo[], from: FtpEntryInfo | undefined, to: FtpEntryInfo): FtpEntryInfo[] {
  const ends = [from ?? to, to].map(one => list.findIndex(entry => entry.name === one.name))
  const [first, last] = [Math.max(0, Math.min(...ends)), Math.max(...ends)]
  const all = list.slice(first, last + 1)

  return ends[0]! > ends[1]! ? all.reverse() : all
}

/**
 * What is chosen with one more, or, when it was chosen, without it; or that one alone.
 *
 * @param chosen what was chosen
 * @param entry the one
 * @param add whether it is added
 * @returns what is chosen
 */
function withOne(chosen: readonly FtpEntryInfo[], entry: FtpEntryInfo, add: boolean): readonly FtpEntryInfo[] {
  if (!add) {
    return [entry]
  }
  const others = chosen.filter(one => one.name !== entry.name)

  return others.length < chosen.length ? others : [...chosen, entry]
}

/**
 * What is chosen once something is pressed.
 *
 * @param list the list, as it is shown
 * @param chosen what was chosen
 * @param entry what is pressed
 * @param press how
 * @returns what is chosen; a range begins at the first
 */
export function choosing(
  list: readonly FtpEntryInfo[], chosen: readonly FtpEntryInfo[], entry: FtpEntryInfo, press: Press,
): readonly FtpEntryInfo[] {
  if (press.menu && chosen.some(one => one.name === entry.name)) {
    return chosen
  }

  return press.range ? between(list, chosen[0], entry) : withOne(chosen, entry, press.add)
}
