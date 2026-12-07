// The log browser's log: read into tables here, so that the UI gets only what it draws.
import {
  ALL_TABLES, type ControlOutcome, type FtpData, type LogExport, type LogFormat, type LogGraph, type LogOpened,
  type LogPlace, type LogSpectrogram, type LogSpectrum, type OpenLog, type Requests,
} from '@flight-deck/contract'
import {
  anonymous, cellsOf, compassFits, evaluate, ExpressionError, findings, folderOf, type Graph, type Log,
  type LogTable, modesOf, notesOf, type Order, orderOf, paramsOf, parseExpression, placesAt, readDataFlash,
  readTextLog, readTlog, reduced, shotsAfter, shotsOf, spectrogramOf, spectrumOf, textsOf, toAllCsv, toCsv, toGpx,
  toKml, toMatlab, toTextLog, toWaypoints, toWideCsv, trackOf, tracksOf, typeOf,
} from '@flight-deck/logs'
import { setImmediate } from 'node:timers/promises'
import { FIELD_FUNCTIONS, earthField } from './earthField'
import { DONE, refusal } from './outcomes'

/** A part of the time (s). */
type Stretch = { from: number, to: number }

/** A refusal. */
type Refused = Extract<ControlOutcome, { ok: false }>

/** The byte a DataFlash log's messages begin with. */
const DATAFLASH = 0xA3

/** About how many points a graph has at most. */
const POINTS = 4000

/** The most rows given at a time. */
const ROWS = 2000

/** Lets the rest of the backend run. */
const pause = async (): Promise<void> => {
  await setImmediate()
}

/**
 * When the last message of a log was.
 *
 * @param log the log
 * @returns seconds
 */
function lengthOf(log: Log): number {
  return [...log.tables.values()].reduce((last, table) => Math.max(last, table.time.at(-1) ?? 0), 0)
}

/**
 * The strength of the Earth's magnetic field where a log was flown.
 *
 * @param track where it was
 * @returns gauss; NaN when it does not say
 */
function strengthAt(track: OpenLog['track']): number {
  const at = track[Math.floor(track.length / 2)]

  return at === undefined ? Number.NaN : Math.hypot(...earthField(at.lat, at.lon))
}

/**
 * A log as the UI hears of it.
 *
 * @param name the file's name
 * @param log the log
 * @returns what is said of it
 */
function described(name: string, log: Log): OpenLog {
  const [params, track] = [paramsOf(log), trackOf(log)]

  return {
    name, seconds: lengthOf(log), beginsAt: log.beginsAt, skipped: log.skipped,
    tables: [...log.tables.values()].map(table => ({
      name: table.name, count: table.time.length,
      fields: table.columns.map(column => ({ name: column.name, unit: column.unit, text: column.texts !== undefined })),
    })),
    modes: modesOf(log), notes: notesOf(log), texts: textsOf(log), track, tracks: tracksOf(log),
    findings: findings(log), compasses: compassFits(log, params, strengthAt(track)),
    params: [...params].map(([key, value]) => ({ name: key, value })),
  }
}

/**
 * A row of a table, as texts.
 *
 * @param table the table
 * @param i which
 * @returns the texts, the time first
 */
function rowOf(table: LogTable, i: number): string[] {
  return [table.time[i]!.toFixed(3), ...table.columns.map(column => column.texts?.[i] ?? String(column.values[i]))]
}

/**
 * A file that was made.
 *
 * @param file its bytes or text
 * @returns the answer
 */
function filed(file: string | Uint8Array): FtpData {
  return { ok: true, data: typeof file === 'string' ? new TextEncoder().encode(file) : file }
}

/**
 * A log without where it was flown: moved some degrees, nobody knows how many.
 *
 * @param name the file's name
 * @param data what it holds
 * @returns the log, or why not
 */
export async function anonymized(name: string, data: Uint8Array): Promise<FtpData> {
  const far = (least: number, most: number): number => (least + Math.random() * (most - least)) * (Math.random() < 0.5 ? -1 : 1)
  const moved = await anonymous(name, data, { lat: far(2, 10), lon: far(10, 90) }, pause)

  return moved.length === 0 ? refusal('logs.reason.notLog', { name }) as Refused : { ok: true, data: moved }
}

/** What writes a log as a file. */
const WRITERS: Readonly<Record<LogFormat, (log: Log, name: string) => Uint8Array | string | null>> = {
  kml: toKml, gpx: toGpx, waypoints: toWaypoints, matlab: toMatlab, all: toAllCsv, text: toTextLog,
}

/** What a log without it can't be saved as, as words. */
const LACKING: Readonly<Partial<Record<LogFormat, string>>> = { waypoints: 'logs.reason.noMission', gpx: 'logs.reason.noPlace' }

/**
 * A log as a file.
 *
 * @param name its name
 * @param log the log
 * @param to the kind of file
 * @returns the file, or why not
 */
function written(name: string, log: Log, to: LogFormat): FtpData {
  const file = WRITERS[to](log, name)

  return file === null ? refusal(LACKING[to]!) as Refused : filed(file)
}

/**
 * What reads a log.
 *
 * @param name the file's name
 * @param data the file
 * @returns it
 */
function readerOf(name: string, data: Uint8Array): typeof readDataFlash {
  if (/\.r?tlog$/iu.test(name)) {
    return readTlog
  }

  // (a .log may be a .bin under another name)
  return /\.log$/iu.test(name) && data[0] !== DATAFLASH ? readTextLog : readDataFlash
}

/**
 * Reads a log.
 *
 * @param name the file's name
 * @param data the file
 * @returns the log, or null when it is none
 */
async function logOf(name: string, data: Uint8Array): Promise<Log | null> {
  const log = await readerOf(name, data)(data, pause)

  return log.tables.size === 0 ? null : log
}

/**
 * A log's file as another kind of file.
 *
 * @param name its name
 * @param data the file
 * @param to the kind
 * @returns the file, or why not
 */
export async function converted(name: string, data: Uint8Array, to: LogFormat): Promise<FtpData> {
  const log = await logOf(name, data)

  return log === null ? refusal('logs.reason.notLog', { name }) as Refused : written(name, log, to)
}

/**
 * The folder a log's file belongs in.
 *
 * @param name its name
 * @param data the file
 * @returns the folder, or null when it is no log
 */
export async function sortedInto(name: string, data: Uint8Array): Promise<string | null> {
  const log = await logOf(name, data)

  return log === null ? null : folderOf(log)
}

/** The log that is open. */
export class Logs {
  private open: { name: string, log: Log } | null = null
  private order: Order | null = null

  /**
   * Opens a log.
   *
   * @param name the file's name
   * @param data what it holds
   * @returns what is said of it, or why not
   */
  async load(name: string, data: Uint8Array): Promise<LogOpened> {
    const log = await logOf(name, data)
    if (log === null) {
      return refusal('logs.reason.notLog', { name }) as Refused
    }
    this.open = { name, log }
    this.order = null

    return { ok: true, log: described(name, log) }
  }

  /**
   * The vehicle of the open log.
   *
   * @returns its MAV_TYPE; null when no DataFlash log is open
   */
  vehicle(): number | null {
    return this.open?.log.kind === 'dataflash' ? typeOf(this.open.log) : null
  }

  /**
   * Closes it.
   *
   * @returns done
   */
  close(): ControlOutcome {
    this.open = null

    return DONE
  }

  /**
   * A graph of an expression.
   *
   * @param expression the expression
   * @param from the first time (s)
   * @param to the last
   * @returns the graph, or what is wrong with the expression
   */
  graph(expression: string, from: number, to: number): LogGraph {
    return this.calculated<LogGraph>(expression, graph => ({ ok: true, ...reduced(graph, { from, to }, POINTS) }))
  }

  /**
   * How strong each frequency is in an expression.
   *
   * @param expression the expression
   * @param stretch the part of the time
   * @param size the most values a spectrum is taken of
   * @returns the spectrum, or why not
   */
  spectrum(expression: string, stretch: Stretch, size?: number): LogSpectrum {
    return this.analysed(expression, stretch, graph => spectrumOf(graph, size))
  }

  /**
   * The same, from time to time.
   *
   * @param expression the expression
   * @param stretch the part of the time
   * @param size the most values a spectrum is taken of
   * @returns the spectra, or why not
   */
  spectrogram(expression: string, stretch: Stretch, size: number): LogSpectrogram {
    return this.analysed(expression, stretch, graph => spectrogramOf(graph, size))
  }

  /**
   * Makes something of a part of an expression's values.
   *
   * @param expression the expression
   * @param stretch the part of the time
   * @param make makes it, or null of too few values
   * @returns it, or why not
   */
  private analysed<T>(expression: string, stretch: Stretch, make: (graph: Graph) => T | null): Refused | T & { ok: true } {
    return this.calculated<Refused | T & { ok: true }>(expression, ({ time, values }) => {
      const [first, end] = [time.findIndex(t => t >= stretch.from), time.findLastIndex(t => t <= stretch.to) + 1]
      const made = first < 0 ? null : make({ time: time.subarray(first, end), values: values.subarray(first, end) })

      return made === null ? refusal('logs.reason.short') as Refused : { ok: true, ...made }
    })
  }

  /**
   * Makes something of an expression's values.
   *
   * @param expression the expression
   * @param make makes it
   * @returns it, or why not
   */
  private calculated<T>(expression: string, make: (graph: Graph) => T): T | Refused {
    if (this.open === null) {
      return refusal('logs.reason.none') as Refused
    }

    try {
      return make(evaluate(this.open.log, parseExpression(expression), FIELD_FUNCTIONS))
    } catch (error) {
      if (error instanceof ExpressionError) {
        return refusal(`logs.reason.${error.code}`, { at: error.at }) as Refused
      }
      throw error
    }
  }

  /**
   * Rows of the whole log, in the order the messages came.
   *
   * @param from the first
   * @param count how many
   * @returns the rows
   */
  private allRows(from: number, count: number): string[][] {
    this.order ??= orderOf(this.open?.log ?? { tables: new Map() })
    const { order } = this
    const many = Math.max(0, Math.min(ROWS, count, order.count - from))

    return Array.from({ length: many }, (_, i) => cellsOf(order.at(from + i)))
  }

  /**
   * Rows of a table.
   *
   * @param name the table
   * @param from the first
   * @param count how many
   * @returns the rows
   */
  rows(name: string, from: number, count: number): string[][] {
    if (name === ALL_TABLES) {
      return this.allRows(from, count)
    }
    const table = this.open?.log.tables.get(name)
    if (table === undefined) {
      return []
    }
    const many = Math.max(0, Math.min(ROWS, count, table.time.length - from))

    return Array.from({ length: many }, (_, i) => rowOf(table, from + i))
  }

  /**
   * Where the camera's pictures were taken.
   *
   * @param log the log
   * @param of the camera's table, its delay, and what says where the vehicle was
   * @returns where each was taken
   */
  private shots(log: Log, of: Extract<Requests['log.places']['params'], { table: string }>): (LogPlace | null)[] {
    const { table, delay = 0, by } = of

    return delay === 0 && by === undefined ? shotsOf(log, table) : shotsAfter(log, table, delay, by)
  }

  /**
   * Where pictures were taken.
   *
   * @param of the camera's table, or times (s)
   * @returns the places
   */
  places(of: Requests['log.places']['params']): (LogPlace | null)[] {
    if (this.open === null) {
      return []
    }

    return 'table' in of ? this.shots(this.open.log, of) : placesAt(this.open.log, of.times, of.by)
  }

  /**
   * The log for other programs.
   *
   * @param what the kind of file, and the table of one that holds a table
   * @returns the file, or why not
   */
  export(what: LogExport): FtpData {
    if (this.open === null) {
      return refusal('logs.reason.none') as Refused
    }
    const { name, log } = this.open
    if (what.to === 'csv') {
      return filed(this.csv(what.table))
    }

    return what.to === 'wide' ? filed(toWideCsv(log, what.tables)) : written(name, log, what.to)
  }

  /**
   * A table as CSV.
   *
   * @param name the table
   * @returns the text ('' when there is none)
   */
  private csv(name: string): string {
    const table = this.open?.log.tables.get(name)

    return table === undefined ? '' : toCsv(table)
  }
}
