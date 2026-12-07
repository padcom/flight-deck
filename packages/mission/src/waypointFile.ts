// Waypoint files (`QGC WPL 110`), the text Mission Planner, QGroundControl and MAVProxy read and write: a header, then a line per
// item, its twelve values apart by tabs: number, current, frame, command, the four parameters, latitude, longitude, altitude,
// autocontinue. Line 0 is home, which is the vehicle's own: it is written for the programs that expect it and left out when read.
import { showNumber } from '@flight-deck/numbers'
import type { PlanItem } from './model'
import { type BareItem, type Placed, placeFields, usualFrame } from './wire'

/** What the file begins with. */
const HEADER = 'QGC WPL 110'

/** The least a header must say (a file of another version has other columns). */
const HEADER_PATTERN = /^QGC WPL 110\s*$/u

/** How many values a line has. */
const COLUMNS = 12

/** A file that is not one, or a line of it that is no good. */
export class WaypointFileError extends Error {
  /**
   * An error.
   *
   * @param line the number of the line (from 1) that is no good; null when the file is not a waypoint file at all
   */
  constructor(readonly line: number | null) {
    super(line === null ? 'not a waypoint file' : `line ${line} is not a waypoint`)
    this.name = 'WaypointFileError'
  }
}

/**
 * A number as the file writes it.
 *
 * @param value the number; null is one that is not given
 * @returns the text
 */
function textOf(value: number | null): string {
  return value === null ? 'NaN' : showNumber(value)
}

/**
 * A line of the file.
 *
 * @param seq the item's number
 * @param item the item
 * @returns the line
 */
function lineOf(seq: number, item: BareItem): string {
  const { frame, command, p1, p2, p3, p4, lat, lon, alt } = item

  return [
    seq,
    Number(seq === 0),
    frame,
    command,
    ...[p1, p2, p3, p4].map(textOf),
    ...[lat, lon].map(Number),
    showNumber(Number(alt)),
    Number(item.autocontinue),
  ].join('\t')
}

/**
 * A mission as a waypoint file.
 *
 * @param items the items
 * @param home home, or null when it is not known (it is written as 0, 0)
 * @returns the text
 */
export function formatWaypoints(items: readonly PlanItem[], home: Placed | null): string {
  const first: BareItem = {
    command: 16, frame: 0, p1: 0, p2: 0, p3: 0, p4: 0, autocontinue: true, ...home ?? { lat: 0, lon: 0, alt: 0 },
  }

  return [HEADER, ...[first, ...items].map((item, seq) => lineOf(seq, item)), ''].join('\n')
}

/**
 * A parameter of a line: a number, or null for a NaN (one that is not given).
 *
 * @param text the text
 * @returns the number or null; undefined when it is neither
 */
function parameterOf(text: string): number | null | undefined {
  if (/^nan$/iu.test(text)) {
    return null
  }
  const value = Number(text)

  return text !== '' && Number.isFinite(value) ? value : undefined
}

/**
 * The values of a line, all numbers but the parameters (the fifth to the eighth), which may be null.
 *
 * @param text the line
 * @param line its number in the file, for the error
 * @returns the values
 */
function valuesOf(text: string, line: number): (number | null)[] {
  const values = text.trim().split(/\s+/u).map(parameterOf)
  const mayBeNull = (i: number): boolean => i >= 4 && i < 8
  const good = (value: number | null | undefined, i: number): boolean => value !== undefined
    && (value !== null || mayBeNull(i))
  if (values.length !== COLUMNS || !values.every(good)) {
    throw new WaypointFileError(line)
  }

  return values as (number | null)[]
}

/**
 * The item a line says.
 *
 * @param text the line
 * @param line its number in the file, for the error
 * @returns the item
 */
function itemOf(text: string, line: number): BareItem {
  const values = valuesOf(text, line)
  const [, , frame, command, , , , , lat, lon, alt, autocontinue] = values as number[]
  const [p1, p2, p3, p4] = values.slice(4, 8) as [number | null, number | null, number | null, number | null]

  return {
    command: command!, frame: usualFrame(frame!), p1, p2, p3, p4, autocontinue: autocontinue !== 0,
    ...placeFields(command!, { lat: lat!, lon: lon!, alt: alt! }),
  }
}

/**
 * The home a waypoint file has.
 *
 * @param text the file, which is one
 * @returns home; null when it has none, or one that says nothing
 */
export function homeOfWaypoints(text: string): Placed | null {
  const line = String(text.split(/\r?\n/u)[1])
  const [seq, , , command, , , , , lat, lon, alt] = line.trim().split(/\s+/u).map(Number)
  const none = [seq !== 0, command !== 16, !Math.hypot(lat!, lon!)].includes(true)

  return none ? null : { lat: lat!, lon: lon!, alt: alt! }
}

/**
 * The mission a waypoint file says (without its line of home).
 *
 * @param text the file's text
 * @returns the items
 */
export function parseWaypoints(text: string): BareItem[] {
  const [header, ...lines] = text.replace(/^\uFEFF/u, '').split(/\r?\n/u)
  if (!HEADER_PATTERN.test(header!)) {
    throw new WaypointFileError(null)
  }
  const numbered = lines.map((line, i) => ({ text: line, line: i + 2 })).filter(entry => entry.text.trim() !== '')

  const items = numbered.map(entry => itemOf(entry.text, entry.line))

  // (a file of fences may have no line of home)
  return Number(items[0]?.command) >= 5000 ? items : items.slice(1)
}
