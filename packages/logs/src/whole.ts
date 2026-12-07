// A whole log, its messages in the order they came: as rows, as text (`.log`), and as CSV; and where it flew as GPX.
import { quoted } from './exports'
import { type Column, type Log, type LogTable, columnOf } from './table'

/** How many lines are written at a time. */
const PART = 5000

/** A message: its table, and its row there. */
export interface Place {
  /** The table. */
  table: LogTable
  /** The row. */
  row: number
}

/** The messages of a log in order. */
export interface Order {
  /** How many there are. */
  count: number
  /** One of them. */
  at(index: number): Place
}

/**
 * The messages of a log in the order they came.
 *
 * @param log the log
 * @param names the tables wanted (default: all)
 * @returns them
 */
export function orderOf(log: Pick<Log, 'tables'>, names: readonly string[] = [...log.tables.keys()]): Order {
  const tables = names.flatMap(name => log.tables.get(name) ?? [])
  const starts: number[] = []
  const count = tables.reduce((sum, table) => {
    starts.push(sum)

    return sum + table.time.length
  }, 0)
  const times = new Float64Array(count)
  tables.forEach((table, i) => times.set(table.time, starts[i]))
  const order = Uint32Array.from(times.keys()).sort((a, b) => times[a]! - times[b]! || a - b)

  return {
    count,
    at: index => {
      const here = order[index]!
      const of = starts.findLastIndex(start => start <= here)

      return { table: tables[of]!, row: here - starts[of]! }
    },
  }
}

/**
 * A field's value in a row.
 *
 * @param column the field
 * @param row the row
 * @returns the value
 */
function valueOf(column: Column, row: number): string {
  return column.texts?.[row] ?? String(column.values[row])
}

/**
 * The cells of a message: its time, its table, and each field with its value.
 *
 * @param place the message
 * @returns the cells
 */
export function cellsOf(place: Place): string[] {
  const { table, row } = place
  const fields = table.columns.map(column => `${column.name} ${valueOf(column, row)}`)

  return [table.time[row]!.toFixed(3), table.name, fields.join(', ')]
}

/**
 * Writes lines, some at a time: a text of them all could be too long.
 *
 * @param head the lines before
 * @param count how many there are
 * @param line one of them
 * @returns the bytes
 */
function written(head: readonly string[], count: number, line: (index: number) => string): Uint8Array {
  const encoder = new TextEncoder()
  const parts = [encoder.encode(head.map(one => `${one}\n`).join(''))]

  for (let at = 0; at < count; at += PART) {
    const lines = Array.from({ length: Math.min(PART, count - at) }, (_, i) => `${line(at + i)}\n`)
    parts.push(encoder.encode(lines.join('')))
  }
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let end = 0
  parts.forEach(part => {
    all.set(part, end)
    end += part.length
  })

  return all
}

/**
 * All of a log as CSV: a line for each message, its time, its name, and each field with its value.
 *
 * @param log the log
 * @returns the file
 */
export function toAllCsv(log: Log): Uint8Array {
  const order = orderOf(log)

  return written([], order.count, index => {
    const { table, row } = order.at(index)
    const fields = table.columns.flatMap(column => [column.name, quoted(valueOf(column, row))])

    return [table.time[row]!.toFixed(6), table.name, ...fields].join(',')
  })
}

/**
 * Tables of a log as one wide CSV, with a column for each field of each (DashWare reads that).
 *
 * @param log the log
 * @param names the tables
 * @returns the file
 */
export function toWideCsv(log: Log, names: readonly string[]): Uint8Array {
  const wanted = [...log.tables.keys()].filter(name => names.includes(name) || names.includes(name.replace(/\[\d+\]$/u, '')))
  const widths = wanted.map(name => log.tables.get(name)!.columns.length)
  const before = new Map(wanted.map((name, i) => [name, widths.slice(0, i).reduce((sum, width) => sum + width, 0)]))
  const total = widths.reduce((sum, width) => sum + width, 0)
  const head = ['TimeMS', ...wanted.flatMap(name => log.tables.get(name)!.columns.map(column => `${name}_${column.name}`))]
  const order = orderOf(log, wanted)

  return written([head.join(',')], order.count, index => {
    const { table, row } = order.at(index)
    const cells = table.columns.map(column => quoted(valueOf(column, row)))
    const [left, right] = [before.get(table.name)!, total - before.get(table.name)! - cells.length]

    const empty = (many: number): string[] => Array<string>(many).fill('')

    return [(table.time[row]! * 1000).toFixed(0), ...empty(left), ...cells, ...empty(right)].join(',')
  })
}

/**
 * A table's name, without which of several it is of.
 *
 * @param name the name
 * @returns the name of them all
 */
const plain = (name: string): string => name.replace(/\[\d+\]$/u, '')

/**
 * A log as text (`.log`): its formats, then a line for each message.
 *
 * @param log the log
 * @returns the file
 */
export function toTextLog(log: Log): Uint8Array {
  const kinds = new Map([...log.tables.values()].map(table => [plain(table.name), table]))
  const timed = (table: LogTable): boolean => table.columns.some(column => column.name === 'TimeUS')
  const formats = [...kinds].map(([name, table], i) => {
    const own = table.columns.map(column => ({ name: column.name, kind: column.texts === undefined ? 'd' : 'Z' }))
    const all = [...timed(table) ? [] : [{ name: 'TimeUS', kind: 'Q' }], ...own]

    return `FMT, ${i + 1}, 0, ${name}, ${all.map(one => one.kind).join('')}, ${all.map(one => one.name).join(',')}`
  })
  const order = orderOf(log)

  return written(formats, order.count, index => {
    const { table, row } = order.at(index)
    const time = timed(table) ? [] : [(table.time[row]! * 1e6).toFixed(0)]

    return [plain(table.name), ...time, ...table.columns.map(column => valueOf(column, row))].join(', ')
  })
}

/** Where places are, by table: the fields, and what turns them into degrees and metres above the sea. */
const PLACES = [
  { table: 'GPS', fields: ['Lat', 'Lng', 'Alt'], degrees: 1, metres: 1 },
  { table: 'GLOBAL_POSITION_INT', fields: ['lat', 'lon', 'alt'], degrees: 1e-7, metres: 1e-3 },
] as const

/**
 * A point of a GPX file.
 *
 * @param place its latitude, longitude and altitude
 * @param seconds when (since 1970), or null
 * @returns the element
 */
function point(place: readonly number[], seconds: number | null): string {
  const [lat, lon, alt] = place
  const time = seconds === null ? '' : `<time>${new Date(seconds * 1000).toISOString()}</time>`

  return `<trkpt lat="${lat!.toFixed(7)}" lon="${lon!.toFixed(7)}"><ele>${alt!.toFixed(2)}</ele>${time}</trkpt>`
}

/**
 * Where a log's vehicle flew, as GPX.
 *
 * @param log the log
 * @returns the file, or null when the log doesn't say
 */
export function toGpx(log: Log): string | null {
  const of = PLACES.find(({ table, fields }) => fields.every(field => columnOf(log, table, field) !== null))
  if (of === undefined) {
    return null
  }
  const found = of.fields.map(field => columnOf(log, of.table, field)!)
  const factors = [of.degrees, of.degrees, of.metres]
  const { beginsAt } = log
  const seen = (row: number): boolean => found[0]!.column.values[row] !== 0
  const points = Array.from(found[0]!.table.time, (time, row) => {
    const place = found.map(({ column }, i) => column.values[row]! * factors[i]!)

    return `${point(place, beginsAt === null ? null : beginsAt + time)}\n`
  })

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Flight Deck" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
${points.filter((_, row) => seen(row)).join('')}</trkseg></trk></gpx>
`
}
