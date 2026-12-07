// Firmware as Intel HEX text: blocks of bytes and where each goes. Pure.

/** Bytes at an address. */
export interface HexBlock {
  /** The address. */
  at: number
  /** The bytes. */
  data: Uint8Array
}

/** A record of the file. */
interface HexRecord {
  /** Its kind. */
  kind: number
  /** Its address. */
  at: number
  /** Its bytes. */
  data: Uint8Array
}

/** A record: length, address, kind, bytes and checksum, all in hexadecimal. */
const RECORD = /^:(?:[0-9a-f]{2}){5,}$/iu

/** The kinds of record read here: bytes, the end, and the upper half of the addresses that follow. */
const [BYTES, END, UPPER] = [0, 1, 4]

/**
 * Whether a record is whole: as long as it says, and its checksum right.
 *
 * @param bytes the record's bytes
 * @returns true when it is
 */
function whole(bytes: Uint8Array): boolean {
  return bytes.length === Number(bytes[0]) + 5 && bytes.reduce((sum, byte) => sum + byte, 0) % 256 === 0
}

/**
 * A record; throws when it is none.
 *
 * @param line its line
 * @returns the record
 */
function recordOf(line: string): HexRecord {
  const pairs = RECORD.test(line) ? line.slice(1).match(/../gu)! : []
  const bytes = Uint8Array.from(pairs, pair => Number.parseInt(pair, 16))
  if (!whole(bytes)) {
    throw new Error('not an Intel HEX file')
  }

  return { kind: bytes[3]!, at: bytes[1]! * 256 + bytes[2]!, data: bytes.subarray(4, -1) }
}

/** A block that records go on adding to. */
interface Growing { at: number, end: number, parts: Uint8Array[] }

/**
 * Adds bytes to the blocks: to the last when they go on from it.
 *
 * @param blocks the blocks, changed
 * @param at where the bytes go
 * @param data the bytes
 */
function add(blocks: Growing[], at: number, data: Uint8Array): void {
  const last = blocks.at(-1)

  if (last?.end === at) {
    last.parts.push(data)
    last.end += data.length
  } else {
    blocks.push({ at, end: at + data.length, parts: [data] })
  }
}

/**
 * A block, once nothing is added any more.
 *
 * @param block the block
 * @returns the same, in one piece
 */
function joined(block: Growing): HexBlock {
  const data = new Uint8Array(block.end - block.at)
  let at = 0
  for (const part of block.parts) {
    data.set(part, at)
    at += part.length
  }

  return { at: block.at, data }
}

/**
 * The blocks that records are.
 *
 * @param records the records
 * @returns the blocks
 */
function blocksOf(records: readonly HexRecord[]): HexBlock[] {
  const blocks: Growing[] = []
  let upper = 0

  for (const { kind, at, data } of records) {
    if (kind === UPPER) {
      upper = (data[0]! * 256 + data[1]!) * 65_536
    } else if (kind === BYTES) {
      add(blocks, upper + at, data)
    }
  }

  return blocks.map(joined)
}

/**
 * The blocks of an Intel HEX file; throws when it is none, or it was cut short.
 *
 * @param text the file
 * @returns the blocks, in order
 */
export function readHex(text: string): HexBlock[] {
  const records = text.split(/\s+/u).filter(line => line !== '').map(line => recordOf(line))
  const blocks = blocksOf(records)
  if (records.at(-1)?.kind !== END || blocks.length === 0) {
    throw new Error('not an Intel HEX file, or not all of it')
  }

  return blocks
}
