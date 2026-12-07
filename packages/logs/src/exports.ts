// A log for other programs: a table as CSV, and the flight as KML.
import { modesOf, trackOf } from './story'
import { type Log, type LogTable, columnOf } from './table'

/** The colours of the modes' lines (KML's order: alpha, blue, green, red). */
const COLOURS = ['ff0000ff', 'ff00ff00', 'ffff0000', 'ff00ffff', 'ffff00ff', 'ffffff00', 'ff0080ff', 'ffff8000']

/**
 * A text as CSV holds it.
 *
 * @param text the text
 * @returns it, in quotes when it needs them
 */
export function quoted(text: string): string {
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * A table as CSV, its times in the first column.
 *
 * @param table the table
 * @returns the text
 */
export function toCsv(table: LogTable): string {
  const head = ['time', ...table.columns.map(column => column.name)].map(quoted).join(',')
  const rows = Array.from(table.time, (time, i) => [
    time, ...table.columns.map(column => (column.texts === undefined ? column.values[i]! : quoted(column.texts[i]!))),
  ].join(','))

  return `${[head, ...rows].join('\n')}\n`
}

/**
 * A text as XML holds it.
 *
 * @param text the text
 * @returns it
 */
function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/**
 * The flight as KML: a line for each mode flown, at its altitude above the ground it took off from.
 *
 * @param log the log
 * @param name the document's name
 * @returns the text
 */
export function toKml(log: Log, name: string): string {
  const track = trackOf(log, 20_000)
  const modes = modesOf(log)
  const parts = modes.length === 0 ? [{ time: 0, text: name }] : modes
  const lines = parts.map((mode, i) => {
    const ends = [...parts.map(part => part.time), Number.POSITIVE_INFINITY]
    const begin = i === 0 ? 0 : mode.time
    const places = track.filter(place => place.time >= begin).filter(place => place.time <= ends[i + 1]!)
    const list = places.map(({ lat, lon, alt }) => `${lon.toFixed(7)},${lat.toFixed(7)},${alt.toFixed(2)}`).join(' ')

    return places.length < 2
      ? ''
      : `<Placemark><name>${escaped(mode.text)}</name>
<Style><LineStyle><color>${COLOURS[i % COLOURS.length]}</color><width>3</width></LineStyle></Style>
<LineString><altitudeMode>relativeToGround</altitudeMode><coordinates>${list}</coordinates></LineString></Placemark>
`
  })

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${escaped(name)}</name>
${lines.join('')}</Document></kml>
`
}

/** The columns of the vehicle's commands a waypoint file has, by the kind of log; and what each is multiplied by. */
const COMMANDS: Readonly<Record<Log['kind'], { table: string, seq: string, columns: string[], factor: number }>> = {
  dataflash: {
    table: 'CMD', seq: 'CNum', columns: ['Frame', 'CId', 'Prm1', 'Prm2', 'Prm3', 'Prm4', 'Lat', 'Lng', 'Alt'], factor: 1,
  },
  tlog: {
    table: 'MISSION_ITEM_INT', seq: 'seq', factor: 1e-7,
    columns: ['frame', 'command', 'param1', 'param2', 'param3', 'param4', 'x', 'y', 'z'],
  },
}

/**
 * The mission a log has (the last there was of each command), as a waypoint file.
 *
 * @param log the log
 * @returns the text, or null when it has none
 */
export function toWaypoints(log: Log): string | null {
  const { table, seq, columns, factor } = COMMANDS[log.kind]
  const numbers = columnOf(log, table, seq)
  const found = columns.map(name => columnOf(log, table, name))
  if (numbers === null || found.includes(null)) {
    return null
  }
  const line = (i: number): string => found.map((one, at) => {
    const value = one!.column.values[i]!

    return at === 6 || at === 7 ? (value * factor).toFixed(8) : String(value)
  }).join('\t')
  const last = new Map(Array.from(numbers.column.values, (number, i) => [number, line(i)] as const))
  const lines = [...last].sort(([a], [b]) => a - b).map(([number, text]) => `${number}\t${Number(number === 0)}\t${text}\t1`)

  return `${['QGC WPL 110', ...lines].join('\n')}\n`
}
