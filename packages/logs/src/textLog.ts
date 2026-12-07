// Reads a DataFlash log that was written out as text (`.log`, as Mission Planner and mavlogdump make them) into tables.
import type { Pause } from './dataflash'
import { Reader } from './dataflash'
import { type FieldSpec, type Log, LogBuilder } from './table'

/** How many lines are read at a time. */
const PART = 20_000

/** The field characters of texts, and of arrays, which have no single value. */
const [TEXTS, ARRAY] = ['nNZM', 'a']

/** The messages that are about the others. */
const ABOUT = new Set(['FMT', 'FMTU', 'UNIT', 'MULT'])

/** The letter of the field which says which of several a message is of, among the units. */
const INSTANCE = '#'

/** A kind of message. */
interface Kind {
  /** Its name. */
  name: string
  /** Its fields, with their places. */
  fields: (FieldSpec & { at: number })[]
  /** How many values it has. */
  count: number
  /** Where its time is, or -1; and how many of it are a second. */
  time: number
  perSecond: number
  /** Where it says which of several it is of, or -1. */
  instance: number
}

/**
 * A kind, as its format says it.
 *
 * @param values the format's values: type, length, name, characters, and the fields' names
 * @returns the kind
 */
function kindOf(values: readonly string[]): Kind {
  const [, , name = '', characters = '', ...names] = values
  const time = names.findIndex(one => one === 'TimeUS' || one === 'TimeMS')
  const fields = names.map((one, at) => ({ name: one, unit: '', text: TEXTS.includes(characters[at] ?? 'f'), at }))

  return {
    name, count: names.length, time, perSecond: names[time] === 'TimeMS' ? 1e3 : 1e6, instance: -1,
    fields: fields.filter(({ at }) => characters[at] !== ARRAY),
  }
}

/** Puts the lines of a text in tables. */
class TextReader {
  readonly builder = new LogBuilder()
  skipped = 0
  private readonly kinds = new Map<string, Kind>()
  private readonly types = new Map<string, Kind>()
  private first: number | null = null
  private time = 0

  /**
   * Takes a line.
   *
   * @param line the line
   */
  take(line: string): void {
    const [name = '', ...values] = line.split(',').map(part => part.trim())

    if (ABOUT.has(name)) {
      this.learn(name, values)
    } else if (line !== '') {
      this.add(name, values, line)
    }
  }

  /**
   * Learns of a kind.
   *
   * @param name the message that tells of it
   * @param values what it tells
   */
  private learn(name: string, values: readonly string[]): void {
    if (name === 'FMT') {
      const kind = kindOf(values)
      this.kinds.set(kind.name, kind)
      this.types.set(values[0]!, kind)
    } else if (name === 'FMTU') {
      Object.assign(this.types.get(values[1]!) ?? {}, { instance: String(values[2]).indexOf(INSTANCE) })
    }
  }

  /**
   * Adds a message.
   *
   * @param name its name
   * @param values its values
   * @param line all of it
   */
  private add(name: string, values: readonly string[], line: string): void {
    const kind = this.kinds.get(name)
    if (kind === undefined || values.length < kind.count) {
      this.skipped += line.length + 1

      return
    }
    // A text may have commas of its own: those at the end.
    const own = [...values.slice(0, kind.count - 1), values.slice(kind.count - 1).join(', ')]
    this.builder.add(kind.instance < 0 ? name : `${name}[${own[kind.instance]}]`, this.timeOf(kind, own), {
      fields: () => kind.fields, values: kind.fields.map(({ at }) => own[at]!),
    })
  }

  /**
   * When a message was.
   *
   * @param kind its kind
   * @param values its values
   * @returns the time (s from the beginning), that of the one before when it doesn't say
   */
  private timeOf(kind: Kind, values: readonly string[]): number {
    if (kind.time >= 0) {
      const seconds = Number(values[kind.time]) / kind.perSecond
      this.first ??= seconds
      this.time = seconds - this.first
    }

    return this.time
  }
}

/**
 * Reads a log that is text.
 *
 * @param data the file
 * @param pause lets others run
 * @returns the log
 */
export async function readTextLog(data: Uint8Array, pause: Pause): Promise<Log> {
  const reader = new TextReader()
  const lines = new TextDecoder().decode(data).split(/\r?\n/u)

  for (let at = 0; at < lines.length; at += PART) {
    lines.slice(at, at + PART).forEach(line => reader.take(line))
    // eslint-disable-next-line no-await-in-loop -- one part at a time
    await pause()
  }
  const tables = reader.builder.done()

  return { kind: 'dataflash', tables, beginsAt: Reader.beginning({ tables }), skipped: reader.skipped }
}
