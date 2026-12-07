// What an enum field needs to decide, apart from the DOM: which options match what was typed, whether the typed text is a
// number that has no name, and where the arrow keys go. The value is a number; the names are help.

import { movedRow } from './rowWindow'
import { plainNumber } from './plainNumber'

/** One value the field can take, and its name. */
export interface EnumOption {
  /** The number that is stored. */
  value: number
  /** What it is called ("Return or land"). */
  label: string
}

const NUMBER = /^-?\d+(?:\.\d+)?$/u

/**
 * Whether some text is a number (a decimal comma is a point, as everywhere a number is typed).
 *
 * @param text what was typed
 * @returns true for "7", "-1", "2.5" and "2,5"
 */
export function isNumber(text: string): boolean {
  return NUMBER.test(plainNumber(text))
}

/**
 * The options that fit what was typed: those whose name contains it, or whose number starts with it. Everything when
 * nothing was typed.
 *
 * @param options all the options
 * @param query what was typed
 * @returns the matching options, in order
 */
export function matching(options: EnumOption[], query: string): EnumOption[] {
  const q = query.trim().toLowerCase()

  return q === '' ? options : options.filter(o => o.label.toLowerCase().includes(q) || String(o.value).startsWith(q))
}

/**
 * The options whose name contains what was typed. Everything when nothing was typed.
 *
 * @param options all the options
 * @param query what was typed
 * @returns the matching options, in order
 */
export function named(options: EnumOption[], query: string): EnumOption[] {
  const q = query.trim().toLowerCase()

  return options.filter(option => option.label.toLowerCase().includes(q))
}

/**
 * Whether the typed text is a number that none of the options has: the field then offers to use it as it is.
 *
 * @param options all the options
 * @param query what was typed
 * @returns true when there is a number with no name
 */
export function offersNumber(options: EnumOption[], query: string): boolean {
  return isNumber(query) && !options.some(o => o.value === Number(plainNumber(query)))
}

/**
 * The number that was typed, if what is in the field is one.
 *
 * @param query what was typed, or null when nothing was
 * @returns the number, or undefined
 */
export function typedNumber(query: string | null): number | undefined {
  return query !== null && isNumber(query) ? Number(plainNumber(query)) : undefined
}

/**
 * The value of the one row there is.
 *
 * @param rows the rows shown
 * @returns its number, or undefined when there are none or several
 */
function onlyOne(rows: EnumOption[]): number | undefined {
  return rows.length === 1 ? rows[0]?.value : undefined
}

/**
 * The value Enter takes: the highlighted row, else a typed number, else the only row there is.
 *
 * @param rows the rows shown
 * @param active the highlighted row, or -1 for none
 * @param query what was typed, or null when nothing was
 * @returns the number, or undefined when Enter has nothing to take
 */
export function chosen(rows: EnumOption[], active: number, query: string | null): number | undefined {
  return rows[active]?.value ?? typedNumber(query) ?? onlyOne(rows)
}

/**
 * The name of a value.
 *
 * @param options all the options
 * @param value the number
 * @returns its name, or undefined when it has none
 */
export function nameOf(options: readonly EnumOption[], value: number): string | undefined {
  return options.find(o => o.value === value)?.label
}

/**
 * Where the highlight goes for a key: down or up one (arrows) or a page (Page Down, Page Up), and stopping at the ends.
 *
 * @param active the highlighted row, or -1 for none
 * @param count how many rows there are
 * @param key `ArrowDown`, `ArrowUp`, `PageDown` or `PageUp` (another key leaves the highlight where it is)
 * @param page how many rows a page is (the rows that fit in the list)
 * @returns the new row
 */
export function moved(active: number, count: number, key: string, page = 1): number {
  const target = ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(key) ? movedRow(key, active, count, page) : -1

  // (the steps are the data table's: rowWindow.ts; another key leaves the highlight where it is)
  return target === -1 ? Math.min(count - 1, Math.max(0, active)) : target
}
