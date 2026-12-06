// The packed parameter file an autopilot serves over MAVLink FTP ("@PARAM/param.pck"): every parameter of the vehicle in
// one short file, names shared with the previous entry stored once, values in their real type. This module is the pure
// codec: bytes in, parameters out, and the other way for tests and simulators. Nothing here talks to a link.
//
// Layout (little-endian), from the documented MAVLink parameter file format:
//   header, 6 bytes:   magic u16 (0x671b, or 0x671c when entries may carry a default), num_params u16 (entries in this
//                      file), total_params u16 (parameters the vehicle has)
//   each entry:        byte 0: low nibble the type (1 INT8, 2 INT16, 3 INT32, 4 FLOAT), high nibble the flags (bit 0: a
//                      default follows the value)
//                      byte 1: low nibble how many leading bytes of the previous name this one shares, high nibble how
//                      many bytes of the name follow those, minus one (so at least one follows)
//                      then those bytes of the name (the ones that are not shared), the value (exactly the type's size),
//                      and with the flag the default (the same type)
//   zero bytes may stand before an entry (no type is 0): they keep a multi-byte value from crossing the edge of a read
//   packet, which is what makes asking for a block again safe.
import { MavParamType, byteAt, readF32, readI16, readI32, readI8, writeF32, writeUint } from '@flight-deck/mavlink'
import { TypedParamValue } from './params'

/** The magic of a file whose entries have no defaults. */
export const PARAM_PACK_MAGIC = 0x671b

/** The magic of a file whose entries may have defaults. */
export const PARAM_PACK_MAGIC_WITH_DEFAULTS = 0x671c

/** How many bytes a read packet carries: the size every read of the file uses, and the one the padding is computed for. */
export const PARAM_PACK_READ_SIZE = 239

/** A packed parameter file that cannot be used. */
export class ParamPackError extends Error {
  /**
   * An error.
   *
   * @param code `BAD_MAGIC`, `TRUNCATED` (the file ends inside an entry or the header), `BAD_ENTRY` (a type or flags that
   * are not valid, a name that does not fit), `COUNT_MISMATCH` (fewer entries than the header says), `TOO_MANY_ENTRIES`
   * (more than it says: a file that is wrong, not one that is cut short), `UNSUPPORTED_TYPE` and `BAD_NAME` and
   * `BAD_READ_SIZE` (when encoding: a value, a name or a read size the format cannot carry)
   * @param message what happened
   */
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'ParamPackError'
  }
}

/** One parameter of the file. */
export interface PackedParam {
  /** Its name. */
  name: string
  /** INT8, INT16, INT32 or REAL32 (FLOAT), as `TypedParamValue.int` / `.real` with that `MavParamType`. */
  value: TypedParamValue
  /** The firmware's default, when the file has it for this parameter (it differs from the value). */
  firmwareDefault?: TypedParamValue
}

/** What a packed parameter file holds. */
export interface ParamPack {
  /** How many parameters the vehicle has (the header's `total_params`); `params` may be a slice of them. */
  total: number
  /** Whether the file could carry defaults (the magic). */
  withDefaults: boolean
  /** In the file's order, which is the order of PARAM_REQUEST_LIST: an entry's place is its parameter's index. */
  params: PackedParam[]
}

/** The size in bytes of each type of the file. */
const SIZES = new Map<number, number>([
  [MavParamType.INT8, 1],
  [MavParamType.INT16, 2],
  [MavParamType.INT32, 4],
  [MavParamType.REAL32, 4],
])

/** The MAV_PARAM_TYPE of each of the file's type nibbles (0 is not one). */
const NIBBLE_TYPES = [0, MavParamType.INT8, MavParamType.INT16, MavParamType.INT32, MavParamType.REAL32]

/** How each integer type of the file is read. */
const INT_READERS = new Map<number, (b: Uint8Array, at: number) => number>([
  [MavParamType.INT8, readI8],
  [MavParamType.INT16, readI16],
  [MavParamType.INT32, readI32],
])

/**
 * The size in bytes of a type of the file.
 *
 * @param type the MAV_PARAM_TYPE
 * @returns the size, or 0 for one it does not have
 */
function sizeOf(type: number): number {
  return SIZES.get(type) ?? 0
}

/**
 * The file's type nibble for a MAV_PARAM_TYPE.
 *
 * @param type the MAV_PARAM_TYPE
 * @returns the nibble, 0 when the file cannot carry it
 */
function nibbleOf(type: number): number {
  return Math.max(NIBBLE_TYPES.indexOf(type, 1), 0)
}

/**
 * The MAV_PARAM_TYPE for a file's type nibble.
 *
 * @param nibble the nibble
 * @returns the type, 0 when it is not one
 */
function typeOfNibble(nibble: number): number {
  return NIBBLE_TYPES[nibble] ?? 0
}

/**
 * A u16 at `at`.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
function u16At(b: Uint8Array, at: number): number {
  return byteAt(b, at) | (byteAt(b, at + 1) << 8)
}

/**
 * The value of `type` at `at`.
 *
 * @param b the bytes
 * @param at where
 * @param type the MAV_PARAM_TYPE
 * @returns the value
 */
function valueAt(b: Uint8Array, at: number, type: number): TypedParamValue {
  const read = INT_READERS.get(type)

  return read ? TypedParamValue.int(read(b, at), type) : TypedParamValue.real(readF32(b, at), type)
}

/**
 * Whether a byte may be in a name: printable ASCII (0x21 to 0x7E, no space).
 *
 * @param x the byte
 * @returns true when it may
 */
function printable(x: number): boolean {
  return x >= 0x21 && x <= 0x7E
}

/**
 * A name as text. A parameter's name is printable ASCII: anything else makes the entry bad, which also keeps the decoder
 * from making text of bytes that are not (a decoder replaces them, it does not refuse them).
 *
 * @param name the bytes
 * @param entry which entry, for the error
 * @returns the text
 */
function textOf(name: Uint8Array, entry: number): string {
  const bad = name.find(x => !printable(x))
  if (bad !== undefined) {
    throw new ParamPackError('BAD_ENTRY', `the name of entry ${entry} has the byte ${bad}, which is not printable ASCII`)
  }

  return new TextDecoder().decode(name)
}

/** Where the decoder is in a file. */
interface Reader {
  /** The file. */
  b: Uint8Array
  /** Its magic. */
  magic: number
  /** Where the next entry (or the padding before it) starts. */
  at: number
  /** The previous entry's name. */
  previous: Uint8Array
}

/**
 * The bytes of the name of the entry at the reader: `common` bytes of the previous name followed by the `fresh` bytes
 * after the entry's first two.
 *
 * @param r the reader
 * @param common how many bytes of the previous name
 * @param fresh how many bytes follow
 * @returns the name
 */
function nameOf(r: Reader, common: number, fresh: number): Uint8Array {
  const name = new Uint8Array(common + fresh)
  name.set(r.previous.subarray(0, common), 0)
  name.set(r.b.subarray(r.at + 2, r.at + 2 + fresh), common)

  return name
}

/**
 * Where the first byte from `at` that is not padding (zero) is.
 *
 * @param b the file
 * @param at where to start
 * @returns where it is (the length when there is none)
 */
function skipPadding(b: Uint8Array, at: number): number {
  const i = b.subarray(at).findIndex(x => x !== 0)

  return i < 0 ? Math.max(b.length, at) : at + i
}

/**
 * The magic of a file, checked with its header's length.
 *
 * @param b the file
 * @returns the magic
 */
function magicOf(b: Uint8Array): number {
  if (b.length < 6) {
    throw new ParamPackError('TRUNCATED', `the file has ${b.length} bytes: its header needs 6`)
  }
  const magic = u16At(b, 0)
  if (magic !== PARAM_PACK_MAGIC && magic !== PARAM_PACK_MAGIC_WITH_DEFAULTS) {
    throw new ParamPackError(
      'BAD_MAGIC',
      `the file starts with ${magic}, not the magic ${PARAM_PACK_MAGIC} of a packed parameter file`,
    )
  }

  return magic
}

/**
 * Checks the flags of an entry.
 *
 * @param r the reader
 * @param index which entry
 * @param flags its flags
 */
function checkFlags(r: Reader, index: number, flags: number): void {
  if (flags > 1) {
    throw new ParamPackError('BAD_ENTRY', `entry ${index} has the flags ${flags}`)
  }
  // A default can only follow where the file says it may (the magic of a file written with defaults).
  if (flags === 1 && r.magic !== PARAM_PACK_MAGIC_WITH_DEFAULTS) {
    throw new ParamPackError('BAD_ENTRY', `entry ${index} has a default, and the file's magic says it has none`)
  }
}

/**
 * The type and flags of the entry at the reader, checked.
 *
 * @param r the reader
 * @param index which entry
 * @returns the MAV_PARAM_TYPE and the flags
 */
function entryHead(r: Reader, index: number): { type: number, flags: number } {
  const first = byteAt(r.b, r.at)
  const type = typeOfNibble(first & 0xF)
  const flags = first >> 4
  if (type === 0) {
    throw new ParamPackError('BAD_ENTRY', `entry ${index} has the type ${first & 0xF}, which the file does not have`)
  }
  checkFlags(r, index, flags)

  return { type, flags }
}

/**
 * How many bytes of the previous name the entry at the reader shares, and how many follow them, checked. (The high
 * nibble is how many bytes of the name follow, minus one: at least one, so a name never rests wholly on the one before
 * it. A vehicle's own file is read this way: the name is the shared bytes and then those.)
 *
 * @param r the reader
 * @param index which entry
 * @returns the shared and the fresh byte counts
 */
function nameHead(r: Reader, index: number): { common: number, fresh: number } {
  if (r.at + 1 >= r.b.length) {
    throw new ParamPackError('TRUNCATED', `the file ends inside entry ${index}`)
  }
  const second = byteAt(r.b, r.at + 1)
  const common = second & 0xF
  const fresh = (second >> 4) + 1
  if (common > r.previous.length) {
    throw new ParamPackError('BAD_ENTRY', `entry ${index} shares ${common} bytes of a name that is ${r.previous.length} long`)
  }
  if (common + fresh > 16) {
    throw new ParamPackError('BAD_ENTRY', `entry ${index} has a name of ${common + fresh} bytes: at most 16`)
  }

  return { common, fresh }
}

/**
 * Reads the entry at the reader (after its padding) and moves past it.
 *
 * @param r the reader
 * @param index which entry
 * @param count how many the header says
 * @returns the parameter
 */
function readEntry(r: Reader, index: number, count: number): PackedParam {
  // Zero bytes before an entry are padding.
  r.at = skipPadding(r.b, r.at)

  if (r.at >= r.b.length) {
    throw new ParamPackError('COUNT_MISMATCH', `the file ends after ${index} of ${count} parameters`)
  }
  const { type, flags } = entryHead(r, index)
  const { common, fresh } = nameHead(r, index)
  const size = sizeOf(type)
  const valueFrom = r.at + 2 + fresh
  const end = valueFrom + size * (1 + flags)
  if (end > r.b.length) {
    throw new ParamPackError('TRUNCATED', `the file ends inside entry ${index}`)
  }
  const nameBytes = nameOf(r, common, fresh)
  const p: PackedParam = { name: textOf(nameBytes, index), value: valueAt(r.b, valueFrom, type) }
  if (flags === 1) {
    p.firmwareDefault = valueAt(r.b, valueFrom + size, type)
  }
  r.previous = nameBytes
  r.at = end

  return p
}

/**
 * The parameters in a packed parameter file. A `ParamPackError` when it cannot be used.
 *
 * @param b the file
 * @returns what it holds
 */
export function decodeParamPack(b: Uint8Array): ParamPack {
  const magic = magicOf(b)
  const count = u16At(b, 2)
  const total = u16At(b, 4)
  const r: Reader = { b, magic, at: 6, previous: new Uint8Array(0) }
  const params: PackedParam[] = []
  while (params.length < count) {
    params.push(readEntry(r, params.length, count))
  }

  if (skipPadding(b, r.at) < b.length) {
    throw new ParamPackError('TOO_MANY_ENTRIES', `the file has more than the ${count} parameters its header says`)
  }

  return { total, withDefaults: magic === PARAM_PACK_MAGIC_WITH_DEFAULTS, params }
}

/**
 * How many bytes of the name `a` and `b` have in common at the start, at most 15 (what a nibble holds) and at most
 * `limit`.
 *
 * @param a one name
 * @param b the other
 * @param limit the most
 * @returns the count
 */
function sharedBytes(a: Uint8Array, b: Uint8Array, limit: number): number {
  const most = Math.min(a.length, b.length, 15, limit)
  const differs = Array.from({ length: most }, (_, i) => a[i] !== b[i]).indexOf(true)

  return differs < 0 ? most : differs
}

/**
 * Appends an integer value to `out`.
 *
 * @param out the entry's bytes
 * @param value the value
 * @param type its MAV_PARAM_TYPE
 */
function putInt(out: number[], value: number, type: number): void {
  if (!INT_READERS.has(type)) {
    throw new ParamPackError('UNSUPPORTED_TYPE', `MAV_PARAM_TYPE ${type} is not an integer type of the file`)
  }
  const bytes = new Uint8Array(sizeOf(type))
  writeUint(bytes, 0, bytes.length, value)
  out.push(...bytes)
}

/**
 * Appends a float value to `out`.
 *
 * @param out the entry's bytes
 * @param value the value
 * @param type its MAV_PARAM_TYPE
 */
function putReal(out: number[], value: number, type: number): void {
  if (type !== MavParamType.REAL32) {
    throw new ParamPackError('UNSUPPORTED_TYPE', `MAV_PARAM_TYPE ${type} is not the float of the file`)
  }
  const bytes = new Uint8Array(4)
  writeF32(bytes, 0, value)
  out.push(...bytes)
}

/**
 * Appends the value (its type's size in bytes) to `out`.
 *
 * @param out the entry's bytes
 * @param v the value
 */
function putValue(out: number[], v: TypedParamValue): void {
  if (v.kind === 'Int') {
    putInt(out, v.value, v.type)
  } else {
    putReal(out, v.value, v.type)
  }
}

/**
 * Appends the header to `out`.
 *
 * @param out the file's bytes
 * @param magic the magic
 * @param count how many entries
 * @param total how many parameters the vehicle has
 */
function writeHeader(out: number[], magic: number, count: number, total: number): void {
  for (const v of [magic, count, total]) {
    out.push(v & 0xFF, (v >> 8) & 0xFF)
  }
}

/** What places an entry's values: where they start in it, their size and how many there are. */
interface ValuePlace {
  /** How many bytes into the entry the first value starts. */
  valueFrom: number
  /** The size of a value. */
  size: number
  /** How many values (1, or 2 with a default). */
  values: number
}

/**
 * Whether the values of an entry that starts at `start` cross a multiple of `readSize`. (Only the values count, not the
 * whole entry: in ArduCopter's own file no value crosses an edge of a 239 byte read, and a name does in some tens of its
 * entries, with the padding no more than the few bytes that keep a value whole.)
 *
 * @param start where the entry starts
 * @param place where its values are
 * @param readSize the size of a read packet
 * @returns true when one crosses
 */
function crosses(start: number, place: ValuePlace, readSize: number): boolean {
  const { valueFrom, size, values } = place

  return size >= 2 && Array.from({ length: values }, (_, v) => start + valueFrom + v * size)
    .some(from => Math.floor(from / readSize) !== Math.floor((from + size - 1) / readSize))
}

/**
 * The bytes of a name, checked.
 *
 * @param name the name
 * @returns the bytes
 */
function nameBytesOf(name: string): Uint8Array {
  const bytes = new TextEncoder().encode(name)
  if (bytes.length < 1 || bytes.length > 16) {
    throw new ParamPackError('BAD_NAME', `the name "${name}" is ${bytes.length} bytes: the file holds 1 to 16`)
  }
  if (!bytes.every(printable)) {
    throw new ParamPackError('BAD_NAME', `the name "${name}" has a character that is not printable ASCII`)
  }

  return bytes
}

/**
 * The flag of a parameter's default, checked.
 *
 * @param p the parameter
 * @param withDefaults whether the file is written with defaults
 * @returns 0x10 with a default, else 0
 */
function defaultFlag(p: PackedParam, withDefaults: boolean): number {
  const hasDefault = p.firmwareDefault !== undefined
  if (hasDefault && !withDefaults) {
    throw new ParamPackError('UNSUPPORTED_TYPE', `"${p.name}" has a default, and the file is written without them`)
  }

  return hasDefault ? 0x10 : 0
}

/**
 * The type nibble of a parameter, with the flag of its default, checked.
 *
 * @param p the parameter
 * @param withDefaults whether the file is written with defaults
 * @returns the entry's first byte
 */
function firstByteOf(p: PackedParam, withDefaults: boolean): number {
  const nibble = nibbleOf(p.value.type)
  if (nibble === 0) {
    throw new ParamPackError('UNSUPPORTED_TYPE', `MAV_PARAM_TYPE ${p.value.type} is not a type of the file`)
  }

  return nibble | defaultFlag(p, withDefaults)
}

/** Where the encoder is in a file. */
interface Writer {
  /** The file so far. */
  out: number[]
  /** The previous entry's name. */
  previous: Uint8Array
  /** Whether the file is written with defaults. */
  withDefaults: boolean
  /** The size of a read packet. */
  readSize: number
}

/**
 * Appends a parameter's entry, with the padding before it.
 *
 * @param w the writer
 * @param p the parameter
 */
function writeEntry(w: Writer, p: PackedParam): void {
  const nameBytes = nameBytesOf(p.name)
  const first = firstByteOf(p, w.withDefaults)
  // At least one byte of the name is written out, so that a name never rests wholly on the one before it.
  const common = sharedBytes(w.previous, nameBytes, nameBytes.length - 1)
  const entry = [first, common | ((nameBytes.length - common - 1) << 4), ...nameBytes.subarray(common)]
  const place = { valueFrom: entry.length, size: sizeOf(p.value.type), values: p.firmwareDefault ? 2 : 1 }
  putValue(entry, p.value)

  if (p.firmwareDefault) {
    putValue(entry, p.firmwareDefault)
  }
  // Pad before the entry until no value in it crosses a read packet's edge.
  while (crosses(w.out.length, place, w.readSize)) {
    w.out.push(0)
  }
  w.out.push(...entry)
  w.previous = nameBytes
}

/**
 * A writer with the file's header written.
 *
 * @param count how many entries
 * @param total how many parameters the vehicle has
 * @param withDefaults whether the file is written with defaults
 * @param readSize the size of a read packet
 * @returns the writer
 */
function startFile(count: number, total: number, withDefaults: boolean, readSize: number): Writer {
  // A read packet smaller than two values cannot hold the padding rule (it would never end, or divide by zero).
  if (readSize < 8) {
    throw new ParamPackError('BAD_READ_SIZE', `a read size of ${readSize} bytes is too small: at least 8`)
  }
  const w: Writer = { out: [], previous: new Uint8Array(0), withDefaults, readSize }
  writeHeader(w.out, withDefaults ? PARAM_PACK_MAGIC_WITH_DEFAULTS : PARAM_PACK_MAGIC, count, total)

  return w
}

/**
 * A packed parameter file holding `params` (the slice of a vehicle that has `total`), with the padding a vehicle puts in
 * for reads of `readSize` bytes: no value, and no default, crosses the edge of a read packet. A `ParamPackError` when
 * the format cannot carry them.
 *
 * @param params the parameters
 * @param total how many parameters the vehicle has
 * @param withDefaults whether the file is written with defaults
 * @param readSize the size of a read packet
 * @returns the file
 */
export function encodeParamPack(params: PackedParam[], total: number, withDefaults = false, readSize = 239): Uint8Array {
  const w = startFile(params.length, total, withDefaults, readSize)
  for (const p of params) {
    writeEntry(w, p)
  }

  return Uint8Array.from(w.out)
}
