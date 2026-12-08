// The Setup pages that are a table of parameters, a row a port: Servo Output (SERVOn_*), Serial Ports (SERIALn_*) and the
// compasses (COMPASS_*, whose names changed). Pure.

/** A column: the message that names it, and its parameter in a row. */
export interface TableColumn {
  /** The message. */
  labelKey: string
  /** The names its parameter may have in row `n`; the first the vehicle has is it. */
  names: (n: number) => string[]
  /** Whether it is twice as wide as another. */
  wide?: boolean
  /** The values of one that is a check box, ticked and not. */
  values?: { on: number, off: number }
}

/** A table of parameters. */
export interface ParamTable {
  /** The screen's class in Mission Planner. */
  screen: string
  /** The message that names a row, with `n`. */
  rowKey: string
  /** The first row. */
  first: number
  /** The last row there may be. */
  last: number
  /** The columns. */
  columns: readonly TableColumn[]
  /** The vehicle's value shown live in a row, if any (VehicleState.values). */
  live?: (n: number) => string
}

/** A row of a table, as the vehicle has it. */
export interface TableRow {
  /** Its number. */
  n: number
  /** The parameter of each column; null for one the vehicle has not. */
  params: (string | null)[]
}

/**
 * The columns of parameters `<prefix><n>_<name>`.
 *
 * @param prefix the prefix
 * @param names the names
 * @returns the columns
 */
function columnsOf(prefix: string, names: readonly string[]): TableColumn[] {
  return names.map(name => ({ labelKey: `setup.table.${name}`, names: n => [`${prefix}${n}_${name}`] }))
}

/**
 * A column of the compasses: COMPASS_USE, COMPASS_USE2 (or COMPASS1_USE) and so on.
 *
 * @param name the column
 * @param old the older name of the first
 * @param numbered the older name of the others
 * @returns the column
 */
function compassColumn(name: string, old = name, numbered = name): TableColumn {
  return {
    labelKey: `setup.table.${name}`,
    names: n => [`COMPASS${n}_${name}`, n === 1 ? `COMPASS_${old}` : `COMPASS_${numbered}${n}`],
  }
}

/** The tables. */
export const TABLES = {
  servo: {
    screen: 'ConfigRadioOutput', rowKey: 'setup.table.servo', first: 1, last: 32, live: n => `servo${n}`,
    columns: columnsOf('SERVO', ['REVERSED', 'FUNCTION', 'MIN', 'TRIM', 'MAX'])
      .map((column, i) => (i === 0 ? { ...column, values: { on: 1, off: 0 } } : column)),
  },
  serial: {
    screen: 'ConfigSerial', rowKey: 'setup.table.serial', first: 0, last: 9,
    columns: columnsOf('SERIAL', ['BAUD', 'PROTOCOL', 'OPTIONS']).map((column, i) => ({ ...column, wide: i === 1 })),
  },
  compass: {
    screen: 'ConfigHWCompass2', rowKey: 'setup.compass.compass', first: 1, last: 3,
    columns: [
      { ...compassColumn('USE'), values: { on: 1, off: 0 } },
      compassColumn('EXTERN', 'EXTERNAL'),
      compassColumn('ORIENT'),
    ],
  },
} as const satisfies Record<string, ParamTable>

/** A table's name. */
export type TableName = keyof typeof TABLES

/**
 * What goes with a protocol of a serial port, as Mission Planner has it.
 *
 * @param protocol the protocol (SERIALn_PROTOCOL)
 * @returns the port's other parameters, by the end of their names
 */
export function withProtocol(protocol: number): Readonly<Record<string, number>> {
  return { 1: { BAUD: 115, OPTIONS: 0 }, 2: { OPTIONS: 0 } }[protocol] ?? {}
}

/**
 * The rows of a table the vehicle has.
 *
 * @param table the table
 * @param has whether it has a parameter
 * @returns the rows
 */
export function tableRows(table: ParamTable, has: (name: string) => boolean): TableRow[] {
  const numbers = Array.from({ length: table.last - table.first + 1 }, (_, i) => table.first + i)

  return numbers
    .map(n => ({ n, params: table.columns.map(column => column.names(n).find(has) ?? null) }))
    .filter(row => row.params.some(name => name !== null))
}

/**
 * What a board calls its serial ports, as ArduPilot's `@SYS/uarts.txt` says (`SERIAL1 USART2 TX =...`).
 *
 * @param text the file
 * @returns the names by the ports' numbers
 */
export function portNames(text: string): Record<number, string> {
  const found = text.matchAll(/^SERIAL(?<n>\d+)\s+(?!TX)(?<name>\S+)/gmu)

  return Object.fromEntries([...found].map(({ groups }) => [Number(groups!.n), groups!.name!]))
}
