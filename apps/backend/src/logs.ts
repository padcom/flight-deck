// The log browser's log: read into tables here, so that the UI gets only what it draws.
import type {
  ControlOutcome, FtpData, LogGraph, LogOpened, LogPlace, LogSpectrogram, LogSpectrum, OpenLog, Requests,
} from '@flight-deck/contract'
import {
  ExpressionError, anonymous, compassFits, type Graph, type Log, type LogTable, evaluate, findings, modesOf, notesOf, paramsOf,
  parseExpression, placesAt, readDataFlash, readTlog, reduced, shotsAfter, shotsOf, spectrogramOf, spectrumOf, textsOf,
  toCsv, toKml, toMatlab, toWaypoints, trackOf, tracksOf, typeOf,
} from '@flight-deck/logs'
import { setImmediate } from 'node:timers/promises'
import { FIELD_FUNCTIONS, earthField } from './earthField'
import { DONE, refusal } from './outcomes'

/** A part of the time (s). */
type Stretch = { from: number, to: number }

/** A refusal. */
type Refused = Extract<ControlOutcome, { ok: false }>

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
 * A text as a file.
 *
 * @param text the text, or null when the log has nothing for it
 * @returns the file, or why not
 */
function filed(text: string | null): FtpData {
  return text === null ? refusal('logs.reason.noMission') as Refused : { ok: true, data: new TextEncoder().encode(text) }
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

/** What writes a log as a text. */
const WRITERS = { kml: toKml, waypoints: toWaypoints }

/** The log that is open. */
export class Logs {
  private open: { name: string, log: Log } | null = null

  /**
   * Opens a log.
   *
   * @param name the file's name
   * @param data what it holds
   * @returns what is said of it, or why not
   */
  async load(name: string, data: Uint8Array): Promise<LogOpened> {
    const log = await (/\.r?tlog$/iu.test(name) ? readTlog : readDataFlash)(data, pause)
    if (log.tables.size === 0) {
      return refusal('logs.reason.notLog', { name }) as Refused
    }
    this.open = { name, log }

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
   * Rows of a table.
   *
   * @param name the table
   * @param from the first
   * @param count how many
   * @returns the rows
   */
  rows(name: string, from: number, count: number): string[][] {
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
  export(what: { to: 'kml' | 'matlab' | 'waypoints' } | { to: 'csv', table: string }): FtpData {
    if (this.open === null) {
      return refusal('logs.reason.none') as Refused
    }
    const { name, log } = this.open
    if (what.to === 'matlab') {
      return { ok: true, data: toMatlab(log) }
    }

    return filed('table' in what ? this.csv(what.table) : WRITERS[what.to](log, name))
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
