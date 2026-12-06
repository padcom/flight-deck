// ArduPilot DataFlash logs (the `.BIN` files of /logs on the vehicle): a reader and an encoder for tests.
//
// A log is a stream of messages, each `0xA3 0x95 <type> <payload>`. The payload's length and fields come from the format
// of that type, which the log itself defines with FMT messages (type 128, the only one known beforehand: `type` u8,
// `length` u8 with the 3 bytes of the header, `name` char[4], `format` char[16], `labels` char[64]). FMTU (units of the
// fields), UNIT (the name of a unit) and MULT (the value of a multiplier) are ordinary messages that the reader also
// takes note of.
//
// The reader is for files of any size and for files that are not to be trusted:
//   - it holds at most one chunk and one message (255 bytes) of the file, and never the file;
//   - bytes that do not start a message are skipped one at a time and counted (`skipped`), so a damaged log yields what
//     can be read, and every byte is looked at once: the work is linear in the size of the file;
//   - a format that does not add up (an unknown field character, a length that is not the one of the fields) is refused
//     and counted;
//   - at most 256 formats exist (the type is a byte), and at most `PROBLEMS_KEPT` problems are described, however many
//     happen.
//
// Field characters: b B (i8, u8), h H (i16, u16), i I (i32, u32), q Q (i64, u64), f d (f32, f64), n N Z (text of 4, 16,
// 64 bytes), c C (i16, u16 times 0.01), e E (i32, u32 times 0.01), L (i32 times 1e-7: latitude, longitude), M (u8: the
// flight mode), a (int16[32]: in `DfMessage.lists`, by `list(name)`; the batch samples of ISBD are such arrays). A 64-bit
// value is held as a number: exact up to 2^53, which holds microseconds for 285 years.
import {
  type ByteStream, readChars, readF32, readF64, readI16, readI32, readI64, readI8, readU16, readU32, readU64, readU8,
  writeF32, writeF64, writeUint,
} from '@flight-deck/mavlink'

/** The first byte of every message. */
export const DF_HEAD1 = 0xA3

/** The second byte of every message. */
export const DF_HEAD2 = 0x95

/** The type of the FMT message. */
export const DF_FMT_TYPE = 128

/** The length of the FMT message (header included). */
export const DF_FMT_LENGTH = 89

/** The longest a message can be (the length is a byte). */
export const DF_MAX_MESSAGE = 255

/** How many problems are described (the rest are only counted). */
export const PROBLEMS_KEPT = 16

/** The field character `a` (int16[32]). */
const ARRAY_KIND = 0x61
/** The field character `Q` (u64). */
const Q_KIND = 0x51
/** The field character `I` (u32). */
const I_KIND = 0x49

/**
 * A map keyed by the bytes of the characters in `chars`.
 *
 * @param entries each characters and their value
 * @returns the map
 */
function byKind<T>(entries: [string, T][]): Map<number, T> {
  return new Map(entries.flatMap(([chars, v]) => [...chars].map(c => [c.charCodeAt(0), v] as [number, T])))
}

const SIZES = byKind([['bBM', 1], ['hHcC', 2], ['iIfeELn', 4], ['qQd', 8], ['N', 16], ['Za', 64]])

const SCALES = byKind([['cCeE', 0.01], ['L', 0.0000001]])

const READERS = byKind<(b: Uint8Array, p: number) => number>([
  ['b', readI8],
  ['BM', readU8],
  ['hc', readI16],
  ['HC', readU16],
  ['ieL', readI32],
  ['IE', readU32],
  ['f', readF32],
  ['d', readF64],
  ['q', (b, p) => Number(readI64(b, p))],
  ['Q', (b, p) => Number(readU64(b, p))],
])

/**
 * How big a field is for a field character.
 *
 * @param kind the character's byte
 * @returns the size, 0 when it is not one
 */
function sizeOfKind(kind: number): number {
  return SIZES.get(kind) ?? 0
}

/**
 * The factor a field character puts on its value: 0.01 for c C e E, 1e-7 for L, else 1.
 *
 * @param kind the character's byte
 * @returns the factor
 */
function scaleOfKind(kind: number): number {
  return SCALES.get(kind) ?? 1
}

/**
 * Whether the field holds text (n N Z).
 *
 * @param kind the character's byte
 * @returns true for a text
 */
export function isTextKind(kind: number): boolean {
  return kind === 0x6E || kind === 0x4E || kind === 0x5A
}

/**
 * `v` as an integer, or null when it is not a number or is beyond what a 64-bit int holds (the numbers of a log are
 * whatever the log says, so they are looked at first).
 *
 * @param v the value
 * @returns the integer, or null
 */
export function intOf(v: number): number | null {
  if (Number.isNaN(v) || v < -9.0e18 || v > 9.0e18) {
    return null
  }

  return Math.trunc(v)
}

/** One field of a format. */
export class DfField {
  /** How big the field is. */
  readonly size: number
  /** The factor the field character puts on the value. */
  readonly scale: number
  /** The unit id from FMTU (the byte of the character; 0 when the log gave none). */
  unitId = 0
  /** The multiplier id from FMTU (the byte of the character; 0 when the log gave none). */
  multId = 0

  /**
   * A field.
   *
   * @param name its name
   * @param kind the field character, as its byte (b, B, h, ...)
   * @param offset where the field starts in the payload
   */
  constructor(readonly name: string, readonly kind: number, readonly offset: number) {
    this.size = sizeOfKind(kind)
    this.scale = scaleOfKind(kind)
  }
}

/**
 * Whether a field is the time of its message: TimeUS (a Q) or TimeMS (an I).
 *
 * @param f the field
 * @returns true when it is
 */
function isTime(f: DfField): boolean {
  return (f.name === 'TimeUS' && f.kind === Q_KIND) || (f.name === 'TimeMS' && f.kind === I_KIND)
}

/** What the FMT message says of a format, its fields aside. */
export interface DfFormatSpec {
  /** The type. */
  type: number
  /** The length of a whole message of this type, header included. */
  length: number
  /** The name. */
  name: string
  /** The field characters as written. */
  format: string
  /** The labels as written (separated by commas). */
  labels: string
}

/** The format of one type of message, as an FMT message defines it. */
export class DfFormat {
  /** The type. */
  readonly type: number
  /** The length of a whole message of this type, header included. */
  readonly length: number
  /** The name. */
  readonly name: string
  /** The field characters as written. */
  readonly format: string
  /** The labels as written (separated by commas). */
  readonly labels: string
  /** The index of the first field called TimeUS (a Q) or TimeMS (an I); -1 when there is none. */
  readonly timeField: number
  /** Whether the time field is TimeMS. */
  readonly timeIsMs: boolean
  /** Whether a field is an array (`a`): only then do messages of this format carry `lists`. */
  readonly hasArrays: boolean

  /**
   * A format (more than four parameters in Pikoc: the FMT's own values come as one object).
   *
   * @param spec the type, length, name, format and labels
   * @param fields the fields
   */
  constructor(spec: DfFormatSpec, readonly fields: DfField[]) {
    this.type = spec.type
    this.length = spec.length
    this.name = spec.name
    this.format = spec.format
    this.labels = spec.labels
    this.timeField = fields.findIndex(f => isTime(f))
    this.timeIsMs = fields[this.timeField]?.kind === I_KIND
    this.hasArrays = fields.some(f => f.kind === ARRAY_KIND)
  }

  /**
   * The index of the field called `name`.
   *
   * @param name the name
   * @returns the index, or -1
   */
  indexOf(name: string): number {
    return this.fields.findIndex(f => f.name === name)
  }
}

/** The fields of a message, by position. */
export interface DfValues {
  /** The numbers (scaled by the field character; 0 for a text). */
  nums: number[]
  /** The texts ("" for a number). */
  texts: string[]
  /** The arrays of the fields that are one (default: none). */
  lists?: number[][]
}

/**
 * A message read from the log, its fields by position (as many as the format has): the numbers (scaled by the field
 * character; 0 for a text), and the texts ("" for a number).
 */
export class DfMessage {
  /** The numbers, by field (scaled by the field character; 0 for a text). */
  readonly nums: number[]
  /** The texts, by field ("" for a number). */
  readonly texts: string[]
  /**
   * The arrays of the fields that are one (the `a` character: 32 int16): for each field, its values, and none for a
   * field that is not an array. Empty altogether for a format that has no array field (nothing is allocated for those).
   */
  readonly lists: number[][]

  /**
   * A message.
   *
   * @param format its format
   * @param offset where the message starts in the log
   * @param values the numbers, the texts and the arrays (one object: a constructor takes at most 4 parameters)
   */
  constructor(readonly format: DfFormat, readonly offset: number, values: DfValues) {
    this.nums = values.nums
    this.texts = values.texts
    this.lists = values.lists ?? []
  }

  /**
   * The values of the array field called `name` (32 of them).
   *
   * @param name the field
   * @returns the values, or null when there is no such field or it is not an array
   */
  list(name: string): number[] | null {
    const l = this.lists[this.format.indexOf(name)]

    return l === undefined || l.length === 0 ? null : l
  }

  /**
   * The number of the field called `name`.
   *
   * @param name the field
   * @returns the number, or null when there is no such field or it is an array (`a`: a batch of samples has no single
   * value; use `list`)
   */
  num(name: string): number | null {
    const i = this.format.indexOf(name)
    const field = this.format.fields[i]

    return field === undefined || field.kind === ARRAY_KIND ? null : this.nums[i] ?? null
  }

  /**
   * The text of the field called `name`.
   *
   * @param name the field
   * @returns the text, or null when there is no such field
   */
  text(name: string): string | null {
    return this.texts[this.format.indexOf(name)] ?? null
  }

  /**
   * The time of the message in microseconds since the vehicle's boot.
   *
   * @returns the time, or -1 when its format has no TimeUS or TimeMS (or the time is no integer)
   */
  timeUs(): number {
    const t = this.nums[this.format.timeField]
    if (t === undefined) {
      return -1
    }

    return intOf(this.format.timeIsMs ? t * 1000 : t) ?? -1
  }
}

/** The units and multipliers the log names, by the byte of the character that stands for them. */
export class DfTables {
  /** The units. */
  readonly units = new Map<number, string>()
  /** The multipliers. */
  readonly mults = new Map<number, number>()

  /**
   * Notes a unit.
   *
   * @param id the character's byte
   * @param label the unit's name
   */
  setUnit(id: number, label: string): void {
    this.units.set(id, label)
  }

  /**
   * Notes a multiplier; one that is not a finite number is not taken (it would only make every value that uses it NaN).
   *
   * @param id the character's byte
   * @param mult the multiplier
   */
  setMult(id: number, mult: number): void {
    if (!Number.isNaN(mult) && Math.abs(mult) < 1.0e300) {
      this.mults.set(id, mult)
    }
  }

  /**
   * The name of the unit of a field, as UNIT gave it.
   *
   * @param field the field
   * @returns the name ("" when the log has none)
   */
  unitOf(field: DfField): string {
    return this.units.get(field.unitId) ?? ''
  }

  /**
   * The multiplier of a field from MULT. It is NOT applied to the values: a field whose character scales it already
   * (c C e E L) states the same factor (ArduPilot 4.7: `Roll` of XKF1 is a `c` with the multiplier 0.01), and for the
   * others this is the factor that takes the raw count to the unit (the time of a message: `TimeUS`, a Q with the
   * multiplier 1e-6 and the unit "s").
   *
   * @param field the field
   * @returns the multiplier: 1 when there is none or it is not known (a log gives 0 for the id '-', "no multiplier")
   */
  multOf(field: DfField): number {
    const m = this.mults.get(field.multId) ?? 1

    return m === 0 || Number.isNaN(m) ? 1 : m
  }
}

/** What went wrong while reading, counted, and the first few in words. */
export class DfProblems {
  /**
   * Bytes that were not part of any message and were skipped (the bytes of an FMT that was refused too): what was read
   * plus this is all the bytes there were.
   */
  skipped = 0
  /** FMT messages that were refused. */
  badFormats = 0
  /** Messages of a type no FMT defined. */
  unknownTypes = 0
  /** Whether the file ended in the middle of a message. */
  truncated = false
  /** How many problems there were in all. */
  count = 0
  /** The first `PROBLEMS_KEPT` problems in words. */
  readonly notes: string[] = []

  /**
   * Counts a problem, and describes it while there is room.
   *
   * @param text the problem
   */
  note(text: string): void {
    this.count += 1

    if (this.notes.length < PROBLEMS_KEPT) {
      this.notes.push(text)
    }
  }
}

/**
 * The fields the characters `kinds` stand for, or null (with the reason in `why`) when one is not known.
 *
 * @param kinds the field characters' bytes
 * @param names the labels
 * @param why where the reason goes
 * @param format the name of the format, for the reason
 * @returns the fields
 */
function fieldsOf(kinds: Uint8Array, names: string[], why: string[], format: string): DfField[] | null {
  const fields: DfField[] = []
  let at = 0
  for (const [i, kind] of kinds.entries()) {
    if (sizeOfKind(kind) === 0) {
      why.push(`${format}: the field character ${kind} is not known`)

      return null
    }
    fields.push(new DfField(names[i] || `field${i}`, kind, at))
    at += sizeOfKind(kind)
  }

  return fields
}

/**
 * What an FMT payload says, its fields aside.
 *
 * @param payload the payload
 * @returns the type, length, name, format and labels
 */
function specOf(payload: Uint8Array): DfFormatSpec {
  return {
    type: readU8(payload, 0),
    length: readU8(payload, 1),
    name: readChars(payload, 2, 4),
    format: readChars(payload, 6, 16),
    labels: readChars(payload, 22, 64),
  }
}

/**
 * The format, when its fields take the length it says.
 *
 * @param spec what the FMT says
 * @param fields the fields
 * @param why where the reason goes when they don't
 * @returns the format, or null
 */
function checkedFormat(spec: DfFormatSpec, fields: DfField[], why: string[]): DfFormat | null {
  const size = 3 + fields.reduce((sum, f) => sum + f.size, 0)
  if (size !== spec.length) {
    why.push(`${spec.name}: the fields take ${size} bytes, the length says ${spec.length}`)

    return null
  }

  return new DfFormat(spec, fields)
}

/**
 * The format an FMT payload defines.
 *
 * @param payload the payload
 * @param why where the reason goes when it does not add up
 * @returns the format, or null when it does not add up
 */
function formatFromFmt(payload: Uint8Array, why: string[]): DfFormat | null {
  const spec = specOf(payload)
  if (spec.type === DF_FMT_TYPE) {
    // The layout of FMT is the one thing the reader needs to know before it reads anything; a log does not get to
    // change it.
    why.push('FMT cannot be defined by a log')

    return null
  }
  const fields = fieldsOf(new TextEncoder().encode(spec.format), spec.labels.split(','), why, spec.name)

  return fields === null ? null : checkedFormat(spec, fields, why)
}

/**
 * Whether an FMT payload is the definition of FMT that the reader has built in (the first message of every log): the
 * type, the length, the name and the field characters; the names of the columns are ArduPilot's to word ("Columns" in
 * 4.7).
 *
 * @param payload the payload
 * @returns true when it is
 */
function isFmtOfFmt(payload: Uint8Array): boolean {
  const s = specOf(payload)

  return s.type === DF_FMT_TYPE && s.length === DF_FMT_LENGTH && s.name === 'FMT' && s.format === 'BBnNZ'
}

/**
 * The number of the field character `k` at `p` in `b`, before the scale.
 *
 * @param b the bytes
 * @param p where
 * @param k the field character's byte
 * @returns the number (0 for a character that is not a number: text, an array)
 */
function numberAt(b: Uint8Array, p: number, k: number): number {
  const read = READERS.get(k)

  return read === undefined ? 0 : read(b, p)
}

/**
 * The 32 int16 of an `a` field at `p`.
 *
 * @param b the bytes
 * @param p where
 * @returns the values
 */
function arrayAt(b: Uint8Array, p: number): number[] {
  return Array.from({ length: 32 }, (_, i) => readI16(b, p + 2 * i))
}

/**
 * The values of a field when it is an array.
 *
 * @param field the field
 * @param b the bytes
 * @param p where it is
 * @returns its values, or none for a field that is not an array
 */
function listAt(field: DfField, b: Uint8Array, p: number): number[] {
  return field.kind === ARRAY_KIND ? arrayAt(b, p) : []
}

/**
 * Decodes the fields of a message of format `f` out of its payload.
 *
 * @param f the format
 * @param b the payload
 * @param offset where the message starts in the log
 * @returns the message
 */
function decodeFields(f: DfFormat, b: Uint8Array, offset: number): DfMessage {
  const nums: number[] = []
  const texts: string[] = []
  const lists: number[][] = []
  for (const field of f.fields) {
    const p = field.offset
    nums.push(numberAt(b, p, field.kind) * field.scale)
    texts.push(isTextKind(field.kind) ? readChars(b, p, field.size) : '')

    if (f.hasArrays) {
      lists.push(listAt(field, b, p))
    }
  }

  return new DfMessage(f, offset, { nums, texts, lists })
}

/**
 * Whether two formats are the same definition.
 *
 * @param a one
 * @param b the other
 * @returns true when they are
 */
function sameFormat(a: DfFormat, b: DfFormat): boolean {
  return a.name === b.name && a.format === b.format && a.labels === b.labels && a.length === b.length
}

/**
 * `v` as an integer, when it is one.
 *
 * @param v the value, or null
 * @returns the integer, or null
 */
function idOf(v: number | null): number | null {
  return v === null ? null : intOf(v)
}

/**
 * Whether a number is not finite (NaN, or beyond 1e300).
 *
 * @param v the number
 * @returns true when it is not
 */
function notFinite(v: number): boolean {
  return Number.isNaN(v) || Math.abs(v) > 1.0e300
}

/**
 * Gives the fields of a format their unit and multiplier ids.
 *
 * @param f the format
 * @param units the unit ids, a character each
 * @param mults the multiplier ids, a character each
 */
function assignIds(f: DfFormat, units: string, mults: string): void {
  const u = new TextEncoder().encode(units)
  const k = new TextEncoder().encode(mults)
  for (const [i, field] of f.fields.entries()) {
    field.unitId = u[i] ?? 0
    field.multId = k[i] ?? 0
  }
}

/** What `step` found: a message, the need for more bytes, or a reason to look again. */
type Step = DfMessage | 'wait' | 'again'

/** The definitions that carry units and multipliers (they have no fixed type: the type FMT gave those names). */
const TABLE_NAMES = new Set(['FMTU', 'UNIT', 'MULT'])

/**
 * Reads messages from chunks of a log, fed with `push`, and gives them with `next`. Holds only what has not been given
 * yet (a chunk and part of a message).
 */
export class DfDecoder {
  /** The formats by type (a byte), the ones defined so far. */
  readonly formats: (DfFormat | null)[] = Array.from({ length: 256 }, () => null)
  /** The units and multipliers. */
  readonly tables = new DfTables()
  /** What went wrong. */
  readonly problems = new DfProblems()
  /** Messages given, by now. */
  messages = 0
  /** Bytes taken in so far. */
  fed = 0
  private buf = new Uint8Array(0)
  private start = 0
  /** The offset in the log of the first byte of `buf`. */
  private base = 0
  /** FMTU, UNIT and MULT by name: the type that FMT gave to each (the first one). */
  private readonly tableTypes = new Map<string, number>()

  /** A decoder that knows only FMT. */
  constructor() {
    const labels = 'Type,Length,Name,Format,Columns'
    const spec = { type: DF_FMT_TYPE, length: DF_FMT_LENGTH, name: 'FMT', format: 'BBnNZ', labels }
    this.formats[DF_FMT_TYPE] = new DfFormat(spec, [
      new DfField('Type', 0x42, 0),
      new DfField('Length', 0x42, 1),
      new DfField('Name', 0x6E, 2),
      new DfField('Format', 0x4E, 6),
      new DfField('Columns', 0x5A, 22),
    ])
  }

  /**
   * Takes more bytes of the log. What is not a whole message yet waits for the next push.
   *
   * @param chunk the bytes
   */
  push(chunk: Uint8Array): void {
    const rest = this.buf.length - this.start
    const joined = new Uint8Array(rest + chunk.length)
    joined.set(this.buf.subarray(this.start), 0)
    joined.set(chunk, rest)
    this.base += this.start
    this.start = 0
    this.buf = joined
    this.fed += chunk.length
  }

  /**
   * The next message.
   *
   * @returns the message, or null when what has been pushed has no more whole ones in it (push more, or `finish`)
   */
  next(): DfMessage | null {
    while (this.start < this.buf.length) {
      const s = this.step()
      if (s === 'wait') {
        return null
      }
      if (s !== 'again') {
        this.messages += 1

        return s
      }
    }

    return null
  }

  /**
   * How many bytes are held, waiting for the rest of a message (never more than a chunk and a message).
   *
   * @returns the count
   */
  held(): number {
    return this.buf.length - this.start
  }

  /** Ends the log: bytes left over that are not a whole message are a truncated end. */
  finish(): void {
    if (this.start < this.buf.length) {
      this.problems.truncated = true
      this.problems.skipped += this.buf.length - this.start
      this.start = this.buf.length
    }
  }

  /**
   * Whether the bytes at `start` may be the head of a message (the second byte may still be to come).
   *
   * @returns true when they may
   */
  private atHead(): boolean {
    const s = this.start

    return this.buf[s] === DF_HEAD1 && (s + 1 >= this.buf.length || this.buf[s + 1] === DF_HEAD2)
  }

  /**
   * Looks at the bytes at `start`.
   *
   * @returns a message, `wait` for more bytes, or `again`
   */
  private step(): Step {
    if (!this.atHead()) {
      this.skip(1)

      return 'again'
    }

    return this.start + 3 > this.buf.length ? 'wait' : this.stepAtHead()
  }

  /**
   * Looks at a message head with its type.
   *
   * @returns a message, `wait` for more bytes, or `again`
   */
  private stepAtHead(): Step {
    const type = readU8(this.buf, this.start + 2)
    const f = this.formats[type]
    if (!f) {
      this.problems.unknownTypes += 1
      this.problems.note(`message of type ${type} at ${this.base + this.start} has no format`)
      this.skip(1)

      return 'again'
    }
    if (this.start + f.length > this.buf.length) {
      return 'wait'
    }
    const at = this.start
    this.start += f.length

    return this.taken(f, at) ?? 'again'
  }

  /**
   * Drops bytes that belong to no message.
   *
   * @param n how many
   */
  private skip(n: number): void {
    this.problems.skipped += n
    this.start += n
  }

  /**
   * The message at `at` (a whole one, of format `f`).
   *
   * @param f its format
   * @param at where it is in `buf`
   * @returns the message, or null for an FMT that was refused (FMT, UNIT, MULT, FMTU are returned too)
   */
  private taken(f: DfFormat, at: number): DfMessage | null {
    const payload = this.buf.slice(at + 3, at + f.length)
    if (f.type === DF_FMT_TYPE) {
      return this.fmtMessage(f, payload, at)
    }
    const msg = decodeFields(f, payload, this.base + at)
    this.note(msg)

    return msg
  }

  /**
   * An FMT message: defines the format it describes (when it adds up) and is given as a message too.
   *
   * @param f the format of FMT
   * @param payload its payload
   * @param at where it is in `buf`
   * @returns the message, or null when it was refused
   */
  private fmtMessage(f: DfFormat, payload: Uint8Array, at: number): DfMessage | null {
    if (isFmtOfFmt(payload)) {
      // Every log begins with the FMT of FMT, as the reader already knows it.
      return decodeFields(f, payload, this.base + at)
    }
    const why: string[] = []
    const defined = formatFromFmt(payload, why)
    if (defined === null) {
      this.refuse(f, at, why.join('; '))

      return null
    }

    return this.define(defined, f, at) ? decodeFields(f, payload, this.base + at) : null
  }

  /**
   * Counts an FMT that was refused.
   *
   * @param f the format of FMT
   * @param at where it is in `buf`
   * @param why the reason
   */
  private refuse(f: DfFormat, at: number, why: string): void {
    this.problems.badFormats += 1
    this.problems.skipped += f.length
    this.problems.note(`FMT at ${this.base + at} refused: ${why}`)
  }

  /**
   * Takes a definition. The first definition of a type stays: messages already read, and offsets already indexed, are
   * of that layout. The same definition again is harmless (logs are joined); another one is refused.
   *
   * @param d the definition
   * @param f the format of FMT
   * @param at where the FMT is in `buf`
   * @returns false when it was refused
   */
  private define(d: DfFormat, f: DfFormat, at: number): boolean {
    const old = this.formats[d.type]
    if (!old) {
      this.formats[d.type] = d
      this.noteTableType(d)

      return true
    }
    if (!sameFormat(old, d)) {
      this.refuse(f, at, `type ${d.type} is ${old.name} already, and this one is ${d.name}`)

      return false
    }

    return true
  }

  /**
   * Remembers the type of FMTU, UNIT or MULT (the first one).
   *
   * @param d a definition
   */
  private noteTableType(d: DfFormat): void {
    if (TABLE_NAMES.has(d.name) && !this.tableTypes.has(d.name)) {
      this.tableTypes.set(d.name, d.type)
    }
  }

  /**
   * The byte-sized id a field holds (a character: -128 to 255); the problem is noted when there is none.
   *
   * @param m the message
   * @param name the field
   * @returns the id, or null when it is not a number or not one of those
   */
  private idIn(m: DfMessage, name: string): number | null {
    const id = idOf(m.num(name))
    if (id === null || id < -128 || id > 255) {
      this.problems.note(`${m.format.name} at ${m.offset}: ${name} is not an id`)

      return null
    }

    return id
  }

  /**
   * Takes note of the messages that carry units and multipliers.
   *
   * @param m the message
   */
  private note(m: DfMessage): void {
    const t = m.format.type
    const noters: [string, (x: DfMessage) => void][] = [
      ['UNIT', x => this.noteUnit(x)],
      ['MULT', x => this.noteMult(x)],
      ['FMTU', x => this.unitsOfFormat(x)],
    ]
    noters.find(([name]) => this.tableTypes.get(name) === t)?.[1](m)
  }

  /**
   * UNIT: a name for an id.
   *
   * @param m the message
   */
  private noteUnit(m: DfMessage): void {
    const id = this.idIn(m, 'Id')
    const label = m.text('Label')
    if (id !== null && label !== null) {
      this.tables.setUnit(id, label)
    }
  }

  /**
   * MULT: a multiplier for an id, when both are numbers that mean something.
   *
   * @param m the message
   */
  private noteMult(m: DfMessage): void {
    const id = this.idIn(m, 'Id')
    const mult = m.num('Mult')
    if (id === null || mult === null) {
      return
    }
    if (notFinite(mult)) {
      this.problems.note(`MULT at ${m.offset}: the multiplier is not a finite number`)

      return
    }
    this.tables.setMult(id, mult)
  }

  /**
   * The format of a type, when it is one.
   *
   * @param type the type, or null
   * @returns the format, or null
   */
  private formatOf(type: number | null): DfFormat | null {
    return type === null || type < 0 ? null : this.formats[type] ?? null
  }

  /**
   * FMTU: gives the fields of a format their unit and multiplier ids.
   *
   * @param m the message
   */
  private unitsOfFormat(m: DfMessage): void {
    const f = this.formatOf(this.idIn(m, 'FmtType'))
    const units = m.text('UnitIds')
    const mults = m.text('MultIds')
    if (f === null || units === null || mults === null) {
      return
    }
    assignIds(f, units, mults)
  }
}

/** A log read from a stream, one message at a time. */
export class DataFlashReader {
  /** The decoder. */
  readonly decoder = new DfDecoder()
  private ended = false

  /**
   * A reader.
   *
   * @param stream the log
   */
  constructor(private readonly stream: ByteStream) {}

  /**
   * The next message.
   *
   * @returns the message, or null at the end of the log
   */
  async next(): Promise<DfMessage | null> {
    for (;;) {
      const m = this.decoder.next()
      if (m !== null || this.ended) {
        return m
      }
      // eslint-disable-next-line no-await-in-loop -- one read after the other
      await this.fill()
    }
  }

  /** Reads the next chunk into the decoder. */
  private async fill(): Promise<void> {
    const chunk = await this.stream.read()
    if (chunk === null) {
      this.ended = true
      this.decoder.finish()
    } else {
      this.decoder.push(chunk)
    }
  }
}

/**
 * Where the messages of each type are in a log, for a log that is not held in memory: the offsets of the first
 * `maxOffsets` messages in all (and how many there are of each type, always).
 */
export class DfIndex {
  /** The offsets kept, by type. */
  readonly offsets = new Map<number, number[]>()
  /** How many messages there are, by type. */
  readonly counts = new Map<number, number>()
  /** How many offsets are kept. */
  kept = 0
  /** Whether offsets were not kept. */
  truncated = false

  /**
   * An index.
   *
   * @param maxOffsets the most offsets kept in all; past it the counts go on and the offsets do not
   */
  constructor(readonly maxOffsets = 1_000_000) {}

  /**
   * Counts a message, and keeps its offset while there is room.
   *
   * @param type its type
   * @param offset where it is
   */
  add(type: number, offset: number): void {
    this.counts.set(type, this.count(type) + 1)

    if (this.kept >= this.maxOffsets) {
      this.truncated = true

      return
    }
    const list = this.offsets.get(type) ?? []
    this.offsets.set(type, list)
    list.push(offset)
    this.kept += 1
  }

  /**
   * How many messages of the type there are.
   *
   * @param type the type
   * @returns the count
   */
  count(type: number): number {
    return this.counts.get(type) ?? 0
  }

  /**
   * The offsets of the messages of the type that were kept (the first ones).
   *
   * @param type the type
   * @returns the offsets
   */
  offsetsOf(type: number): number[] {
    return this.offsets.get(type) ?? []
  }
}

/**
 * Reads a whole log from `stream` and indexes it, holding only the index.
 *
 * @param stream the log
 * @param maxOffsets the most offsets kept
 * @returns the index
 */
export async function indexLog(stream: ByteStream, maxOffsets = 1_000_000): Promise<DfIndex> {
  const reader = new DataFlashReader(stream)
  const index = new DfIndex(maxOffsets)
  // eslint-disable-next-line no-await-in-loop -- one message after the other
  for (let m = await reader.next(); m !== null; m = await reader.next()) {
    index.add(m.format.type, m.offset)
  }

  return index
}

/**
 * The nearest integer to `v` (halves away from zero).
 *
 * @param v the value
 * @returns the integer
 */
function roundOf(v: number): number {
  return Math.trunc(v < 0 ? v - 0.5 : v + 0.5)
}

/**
 * Writes 32 int16 at `at`: the values (rounded), the missing ones as zeros.
 *
 * @param b the bytes
 * @param at where
 * @param values the values
 */
function putArray(b: Uint8Array, at: number, values: number[]): void {
  for (let i = 0; i < 32; i++) {
    writeUint(b, at + 2 * i, 2, roundOf(values[i] ?? 0))
  }
}

/**
 * Writes `text` into `n` bytes at `at`, cut at `n` and padded with zeros.
 *
 * @param b the bytes
 * @param at where
 * @param n how many
 * @param text the text
 */
function putText(b: Uint8Array, at: number, n: number, text: string): void {
  b.fill(0, at, at + n)
  b.set(new TextEncoder().encode(text).subarray(0, n), at)
}

/** The value of one field, as `DfEncoder.add` is given it. */
interface FieldValue {
  /** The number. */
  num: number
  /** The text. */
  text: string
  /** The array. */
  list: number[]
}

/** How a field is written, by field character (the rest are integers). */
type FieldWriter = (b: Uint8Array, field: DfField, v: FieldValue) => void

const WRITERS = byKind<FieldWriter>([
  ['f', (b, field, v) => writeF32(b, field.offset, v.num)],
  ['d', (b, field, v) => writeF64(b, field.offset, v.num)],
  ['nNZ', (b, field, v) => putText(b, field.offset, field.size, v.text)],
  ['a', (b, field, v) => putArray(b, field.offset, v.list)],
])

/**
 * Writes a field: a number is the value, not the raw count (it is divided by the field character's scale).
 *
 * @param b the payload
 * @param field the field
 * @param v its value
 */
function putField(b: Uint8Array, field: DfField, v: FieldValue): void {
  const write = WRITERS.get(field.kind) ?? ((p, f, x) => writeUint(p, f.offset, f.size, roundOf(x.num / f.scale)))
  write(b, field, v)
}

/**
 * Whether a type and the size of its messages can't be defined.
 *
 * @param type the type
 * @param size the size
 * @returns true when they can't
 */
function badHeader(type: number, size: number): boolean {
  return type < 1 || type > 255 || type === DF_FMT_TYPE || size > DF_MAX_MESSAGE
}

/**
 * Whether the texts of an FMT fit their fields.
 *
 * @param name the name
 * @param format the field characters
 * @param labels the labels
 * @returns true when they fit
 */
function textsFit(name: string, format: string, labels: string): boolean {
  return name.length <= 4 && format.length <= 16 && labels.length <= 64
}

/**
 * Writes logs, for tests: the same format the reader reads. Formats are defined with `define` (which writes the FMT
 * message), messages are added with `add`, and `bytes` gives the log.
 */
export class DfEncoder {
  /** The formats by type. */
  readonly formats: (DfFormat | null)[] = Array.from({ length: 256 }, () => null)
  private readonly parts: Uint8Array[] = []
  private total = 0

  /**
   * Defines a type (and writes its FMT).
   *
   * @param type the type
   * @param name its name
   * @param format its field characters
   * @param labels its labels
   * @returns false when the format does not add up
   */
  define(type: number, name: string, format: string, labels: string): boolean {
    const size = [...new TextEncoder().encode(format)].reduce((sum, k) => sum + sizeOfKind(k), 3)
    if (badHeader(type, size) || !textsFit(name, format, labels)) {
      return false
    }
    const payload = new Uint8Array(DF_FMT_LENGTH - 3)
    payload[0] = type
    payload[1] = size
    putText(payload, 2, 4, name)
    putText(payload, 6, 16, format)
    putText(payload, 22, 64, labels)
    const f = formatFromFmt(payload, [])
    if (f === null) {
      return false
    }
    this.formats[type] = f
    this.write(DF_FMT_TYPE, payload)

    return true
  }

  /**
   * Writes a message of a defined type: `nums` and `texts` have a value for each field (the unused one 0 or ""). A
   * number is the value, not the raw count: it is divided by the field character's scale. An array field (`a`) takes its
   * 32 int16 from `lists[i]` (fewer are padded with zeros, more are cut).
   *
   * @param type the type
   * @param nums the numbers
   * @param texts the texts
   * @param lists the arrays
   * @returns false for a type that is not defined
   */
  add(type: number, nums: number[], texts: string[], lists: number[][] = []): boolean {
    const f = this.formats[type]
    if (!f) {
      return false
    }
    const payload = new Uint8Array(f.length - 3)
    f.fields.forEach((field, i) => {
      putField(payload, field, { num: nums[i] ?? 0, text: texts[i] ?? '', list: lists[i] ?? [] })
    })
    this.write(type, payload)

    return true
  }

  /**
   * Writes bytes as they are (garbage, a cut message): for tests of damaged logs.
   *
   * @param b the bytes
   */
  raw(b: Uint8Array): void {
    this.parts.push(b)
    this.total += b.length
  }

  /**
   * The log.
   *
   * @returns its bytes
   */
  bytes(): Uint8Array {
    const out = new Uint8Array(this.total)
    let at = 0
    for (const part of this.parts) {
      out.set(part, at)
      at += part.length
    }

    return out
  }

  /**
   * Writes a message.
   *
   * @param type its type
   * @param payload its payload
   */
  private write(type: number, payload: Uint8Array): void {
    const m = new Uint8Array(3 + payload.length)
    m[0] = DF_HEAD1
    m[1] = DF_HEAD2
    m[2] = type
    m.set(payload, 3)
    this.raw(m)
  }
}
