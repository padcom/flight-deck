// A log in memory: for each kind of message a table, with the time of each message (seconds from the log's beginning) and a
// column for each of its fields.

/** A field of every message of a kind. */
export interface Column {
  /** Its name. */
  readonly name: string
  /** Its unit ('' when it has none). */
  readonly unit: string
  /** Its values (NaN for a text). */
  readonly values: Float64Array
  /** Its texts, when it is one. */
  readonly texts?: readonly string[]
}

/** The messages of a kind. */
export interface LogTable {
  /** Its name: `ATT`, or `IMU[1]` for the second of several. */
  readonly name: string
  /** When each message was, in seconds. */
  readonly time: Float64Array
  /** The fields. */
  readonly columns: readonly Column[]
}

/** A log. */
export interface Log {
  /** What kind of log it is. */
  readonly kind: 'dataflash' | 'tlog'
  /** The tables, by name. */
  readonly tables: ReadonlyMap<string, LogTable>
  /** When the log begins (seconds since 1970), or null when it does not say. */
  readonly beginsAt: number | null
  /** How many bytes could not be read. */
  readonly skipped: number
}

/** A field, before its values are known. */
export interface FieldSpec {
  /** Its name. */
  name: string
  /** Its unit. */
  unit: string
  /** Whether it is a text. */
  text: boolean
}

/** Numbers that grow. */
class Numbers {
  private all = new Float64Array(64)
  private length = 0

  /**
   * Adds a number.
   *
   * @param value the number
   */
  push(value: number): void {
    if (this.length === this.all.length) {
      const more = new Float64Array(this.length * 2)
      more.set(this.all)
      this.all = more
    }
    this.all[this.length] = value
    this.length += 1
  }

  /**
   * The numbers.
   *
   * @returns a copy of them
   */
  done(): Float64Array {
    return this.all.slice(0, this.length)
  }
}

/** A table that grows. */
class Growing {
  private readonly time = new Numbers()
  private readonly numbers: Numbers[]
  private readonly texts: string[][]

  /**
   * A table.
   *
   * @param name its name
   * @param fields its fields
   */
  constructor(readonly name: string, private readonly fields: readonly FieldSpec[]) {
    this.numbers = fields.map(() => new Numbers())
    this.texts = fields.map(() => [])
  }

  /**
   * Adds a message.
   *
   * @param time its time (s)
   * @param values the value of each field
   */
  add(time: number, values: readonly (number | string)[]): void {
    this.time.push(time)
    this.fields.forEach((field, i) => {
      const value = values[i]!
      if (field.text) {
        this.texts[i]!.push(String(value))
      } else {
        this.numbers[i]!.push(Number(value))
      }
    })
  }

  /**
   * The table.
   *
   * @returns it
   */
  done(): LogTable {
    const time = this.time.done()

    return {
      name: this.name, time,
      columns: this.fields.map(({ name, unit, text }, i) => ({
        name, unit, values: text ? new Float64Array(time.length).fill(Number.NaN) : this.numbers[i]!.done(),
        ...text && { texts: this.texts[i]! },
      })),
    }
  }
}

/** Builds a log's tables, message by message. */
export class LogBuilder {
  private readonly growing = new Map<string, Growing>()

  /**
   * Adds a message.
   *
   * @param name its table
   * @param time its time (s)
   * @param message its fields (asked for with the first message of a table only) and their values
   * @param message.fields the fields
   * @param message.values the values
   */
  add(name: string, time: number, message: { fields: () => FieldSpec[], values: readonly (number | string)[] }): void {
    let table = this.growing.get(name)
    if (table === undefined) {
      table = new Growing(name, message.fields())
      this.growing.set(name, table)
    }
    table.add(time, message.values)
  }

  /**
   * The tables, by name.
   *
   * @returns them
   */
  done(): Map<string, LogTable> {
    const names = [...this.growing.keys()].sort()

    return new Map(names.map(name => [name, this.growing.get(name)!.done()]))
  }
}

/**
 * A column of a log.
 *
 * @param log the log
 * @param table its table (the first of several may go without its number)
 * @param column its name
 * @returns the column and its table, or null when the log has none
 */
export function columnOf(log: Pick<Log, 'tables'>, table: string, column: string): { table: LogTable, column: Column } | null {
  const found = log.tables.get(table) ?? log.tables.get(`${table}[0]`)
  if (found === undefined) {
    return null
  }
  const of = found.columns.find(one => one.name === column)

  return of === undefined ? null : { table: found, column: of }
}
