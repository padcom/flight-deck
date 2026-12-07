// A log as a MATLAB file (level 5, as MathWorks documents it): for each table a matrix `NAME` (the times, then its columns
// that are numbers) and `NAME_label`, the names of its columns, a row of characters each.
import type { Log, LogTable } from './table'

/** The numbers of the format. */
const MI = { int8: 1, uint16: 4, int32: 5, uint32: 6, double: 9, matrix: 14 }

const CLASS = { char: 4, double: 6 }

/** The length of the file's head. */
const HEAD = 128

/** Puts parts together. */
class Bytes {
  private readonly parts: Uint8Array[] = []

  /**
   * Adds an element: its type, its length and its bytes, made up to a multiple of eight.
   *
   * @param type its type
   * @param data its bytes
   */
  element(type: number, data: Uint8Array): void {
    this.add(new Uint8Array(Uint32Array.of(type, data.length).buffer))
    this.add(data)
    this.add(new Uint8Array((8 - data.length % 8) % 8))
  }

  /**
   * Adds bytes.
   *
   * @param data the bytes
   */
  add(data: Uint8Array): void {
    this.parts.push(data)
  }

  /**
   * The bytes.
   *
   * @returns them all
   */
  done(): Uint8Array {
    const all = new Uint8Array(this.parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0
    for (const part of this.parts) {
      all.set(part, at)
      at += part.length
    }

    return all
  }
}

/** A matrix: how many rows and columns, and its values, column by column. */
interface Matrix {
  rows: number
  columns: number
  kind: 'char' | 'double'
  data: Float64Array | Uint16Array
}

/**
 * A name MATLAB takes.
 *
 * @param name the name
 * @returns it
 */
const nameOf = (name: string): string => name.replaceAll(/\W+/gu, '_').replace(/_$/u, '').slice(0, 50)

/**
 * A matrix as an element of the file.
 *
 * @param name its name
 * @param matrix the matrix
 * @returns the bytes
 */
function element(name: string, matrix: Matrix): Uint8Array {
  const { rows, columns, kind, data } = matrix
  const inner = new Bytes()
  inner.element(MI.uint32, new Uint8Array(Uint32Array.of(CLASS[kind], 0).buffer))
  inner.element(MI.int32, new Uint8Array(Int32Array.of(rows, columns).buffer))
  inner.element(MI.int8, new TextEncoder().encode(name))
  inner.element(kind === 'char' ? MI.uint16 : MI.double, new Uint8Array(data.buffer))
  const outer = new Bytes()
  outer.element(MI.matrix, inner.done())

  return outer.done()
}

/**
 * Texts as a matrix of characters, a row each.
 *
 * @param texts the texts
 * @returns the matrix
 */
function textMatrix(texts: readonly string[]): Matrix {
  const columns = Math.max(...texts.map(text => text.length))
  const data = new Uint16Array(texts.length * columns).map((_, i) => {
    const code = texts[i % texts.length]!.charCodeAt(Math.floor(i / texts.length))

    return Number.isNaN(code) ? 32 : code
  })

  return { rows: texts.length, columns, kind: 'char', data }
}

/**
 * A table as two matrices.
 *
 * @param table the table
 * @returns the bytes
 */
function tableBytes(table: LogTable): Uint8Array[] {
  const numbers = table.columns.filter(column => column.texts === undefined)
  const rows = table.time.length
  const data = new Float64Array(rows * (numbers.length + 1))
  data.set(table.time)
  numbers.forEach((column, i) => data.set(column.values, rows * (i + 1)))
  const name = nameOf(/^\d/u.test(table.name) ? `x${table.name}` : table.name)

  return [
    element(name, { rows, columns: numbers.length + 1, kind: 'double', data }),
    element(`${name}_label`, textMatrix(['time', ...numbers.map(column => column.name)])),
  ]
}

/**
 * A log as a MATLAB file.
 *
 * @param log the log
 * @returns the file
 */
export function toMatlab(log: Log): Uint8Array {
  const file = new Bytes()
  const head = new Uint8Array(HEAD).fill(32)
  head.set(new TextEncoder().encode('MATLAB 5.0 MAT-file, made by Flight Deck'))
  head.fill(0, 116, 124)
  head.set([0x00, 0x01, 0x49, 0x4D], 124)
  file.add(head)

  for (const table of log.tables.values()) {
    tableBytes(table).forEach(bytes => file.add(bytes))
  }

  return file.done()
}
