// MAVLink FTP (https://mavlink.io/en/services/ftp.html): the packet that rides in FILE_TRANSFER_PROTOCOL, and a client
// that does one request at a time: reset the sessions, open a file for reading, read a chunk, terminate. Everything is
// asked again after a timeout, with the same sequence number (the vehicle answers a repeat of a request from its cache),
// and every operation can be cancelled with an AbortSignal. Burst reads and filling gaps come on top of this (the next
// module), and so do the other file operations.
//
// The packet (payload of FILE_TRANSFER_PROTOCOL, 251 bytes, little-endian):
//   seq u16, session u8, opcode u8, size u8, req_opcode u8, burst_complete u8, padding u8, offset u32, then up to 239
//   data bytes.
// A reply has opcode Ack (128) or Nack (129), its req_opcode names the request, and its seq is the request's plus one. A
// Nack's first data byte is the error (the second the errno, for `FailErrno`).
import {
  FileTransferProtocol, byteAt, readUint, writeUint, type MavLinkConnection, type Received,
} from '@flight-deck/mavlink'
import { type Target, from } from './operations'

/** The size of the header of a packet. */
export const FTP_HEADER_SIZE = 12

/** The most data one packet carries. */
export const FTP_MAX_DATA = 239

/** The FTP opcodes (MAV_FTP_OPCODE). */
export const FtpOpcode = {
  NONE: 0,
  TERMINATE_SESSION: 1,
  RESET_SESSIONS: 2,
  LIST_DIRECTORY: 3,
  OPEN_FILE_RO: 4,
  READ_FILE: 5,
  CREATE_FILE: 6,
  WRITE_FILE: 7,
  REMOVE_FILE: 8,
  CREATE_DIRECTORY: 9,
  REMOVE_DIRECTORY: 10,
  OPEN_FILE_WO: 11,
  TRUNCATE_FILE: 12,
  RENAME: 13,
  CALC_FILE_CRC32: 14,
  BURST_READ_FILE: 15,
  /** ArduPilot's own opcode: ListDirectory with the time of each entry (`F<name>\t<size>\t<mtime>`). */
  LIST_DIRECTORY_WITH_TIME: 16,
  ACK: 128,
  NACK: 129,
} as const

/** The errors of a Nack (MAV_FTP_ERR). */
export const FtpNack = {
  NONE: 0,
  FAIL: 1,
  FAIL_ERRNO: 2,
  INVALID_DATA_SIZE: 3,
  INVALID_SESSION: 4,
  NO_SESSIONS_AVAILABLE: 5,
  EOF: 6,
  UNKNOWN_COMMAND: 7,
  FILE_EXISTS: 8,
  FILE_PROTECTED: 9,
  FILE_NOT_FOUND: 10,
} as const

/** Why an FTP operation failed. */
export class FtpError extends Error {
  /**
   * An error.
   *
   * @param code `FTP_TIMEOUT` (no answer after the tries), `FTP_ABORTED` (cancelled), `FTP_PROTOCOL` (a packet that is
   * not one), `FTP_EOF`, `FTP_NOT_FOUND`, `FTP_NO_SESSIONS`, `FTP_INVALID_SESSION`, `FTP_PROTECTED`, `FTP_EXISTS`,
   * `FTP_UNKNOWN_COMMAND`, `FTP_ERRNO` (with the vehicle's errno), `FTP_FAILED` (any other Nack)
   * @param message what happened
   * @param errno the errno the vehicle gave with `FTP_ERRNO`, else 0
   */
  constructor(readonly code: string, message: string, readonly errno = 0) {
    super(message)
    this.name = 'FtpError'
  }
}

/**
 * Whether an opcode is a reply's (Ack or Nack).
 *
 * @param opcode the opcode
 * @returns true for Ack and Nack
 */
function isReplyOpcode(opcode: number): boolean {
  return opcode === FtpOpcode.ACK || opcode === FtpOpcode.NACK
}

/**
 * The data bytes of a payload whose header `p` holds.
 *
 * @param b the payload
 * @param p the packet so far
 * @returns the data
 */
function dataOf(b: Uint8Array, p: FtpPacket): Uint8Array {
  const have = Math.min(b.length - FTP_HEADER_SIZE, p.size)
  if (p.size > have && isReplyOpcode(p.opcode)) {
    throw new FtpError('FTP_PROTOCOL', `an FTP reply that says it carries ${p.size} bytes and has ${have}`)
  }

  return b.slice(FTP_HEADER_SIZE, FTP_HEADER_SIZE + have)
}

/** One FTP packet. */
export class FtpPacket {
  /** The sequence number. */
  seq = 0
  /** The session. */
  session = 0
  /** The opcode. */
  opcode = 0
  /** How many bytes of data it carries; in a read request, how many bytes are asked for. */
  size = 0
  /** The opcode of the request a reply answers. */
  reqOpcode = 0
  /** Whether a burst is complete. */
  burstComplete = false
  /** The offset in the file. */
  offset = 0
  /** The data. */
  data: Uint8Array = new Uint8Array(0)

  /**
   * The 251 bytes of the payload of FILE_TRANSFER_PROTOCOL; an `FTP_PROTOCOL` FtpError for more data than a packet carries.
   *
   * @returns the payload
   */
  toPayload(): Uint8Array {
    if (this.data.length > FTP_MAX_DATA) {
      throw new FtpError('FTP_PROTOCOL', `${this.data.length} bytes of data: a packet carries at most ${FTP_MAX_DATA}`)
    }
    const b = new Uint8Array(251)
    writeUint(b, 0, 2, this.seq)
    writeUint(b, 2, 1, this.session)
    writeUint(b, 3, 1, this.opcode)
    writeUint(b, 4, 1, this.size)
    writeUint(b, 5, 1, this.reqOpcode)
    writeUint(b, 6, 1, this.burstComplete ? 1 : 0)
    writeUint(b, 8, 4, this.offset)
    b.set(this.data, FTP_HEADER_SIZE)

    return b
  }

  /**
   * A packet from the bytes of a payload. A payload shorter than the header, or one that says it carries more than it
   * does or more than a packet can, is an `FTP_PROTOCOL` FtpError. (For a reply, `size` is the number of data bytes; a
   * request that asks for bytes, a read, has no data, so its size is not checked against the bytes there.)
   *
   * @param b the payload
   * @returns the packet
   */
  static fromPayload(b: Uint8Array): FtpPacket {
    if (b.length < FTP_HEADER_SIZE) {
      throw new FtpError('FTP_PROTOCOL', `an FTP payload of ${b.length} bytes: its header needs ${FTP_HEADER_SIZE}`)
    }
    const p = new FtpPacket()
    p.seq = readUint(b, 0, 2)
    p.session = byteAt(b, 2)
    p.opcode = byteAt(b, 3)
    p.size = byteAt(b, 4)
    p.reqOpcode = byteAt(b, 5)
    p.burstComplete = byteAt(b, 6) !== 0
    p.offset = readUint(b, 8, 4)

    if (p.size > FTP_MAX_DATA) {
      throw new FtpError('FTP_PROTOCOL', `an FTP packet that says it carries ${p.size} bytes: at most ${FTP_MAX_DATA}`)
    }
    p.data = dataOf(b, p)

    return p
  }
}

/**
 * The FILE_TRANSFER_PROTOCOL message that carries `p` to `target` (network 0).
 *
 * @param target the vehicle
 * @param p the packet
 * @returns the message
 */
export function ftpMessage(target: Target, p: FtpPacket): FileTransferProtocol {
  const m = new FileTransferProtocol()
  m.targetNetwork = 0
  m.targetSystem = target.system
  m.targetComponent = target.component
  m.payload = [...p.toPayload()]

  return m
}

/**
 * The packet in a FILE_TRANSFER_PROTOCOL message (an `FTP_PROTOCOL` FtpError when it isn't one).
 *
 * @param m the message
 * @returns the packet
 */
export function ftpPacketOf(m: FileTransferProtocol): FtpPacket {
  return FtpPacket.fromPayload(Uint8Array.from(m.payload))
}

/** The error codes and words of the Nack errors (FAIL_ERRNO, with its errno, is apart). */
const NACK_ERRORS = new Map<number, [string, string]>([
  [FtpNack.EOF, ['FTP_EOF', 'end of file']],
  [FtpNack.FILE_NOT_FOUND, ['FTP_NOT_FOUND', 'no such file']],
  [FtpNack.NO_SESSIONS_AVAILABLE, ['FTP_NO_SESSIONS', 'the vehicle has no FTP session free']],
  [FtpNack.INVALID_SESSION, ['FTP_INVALID_SESSION', 'the vehicle does not know this session']],
  [FtpNack.FILE_PROTECTED, ['FTP_PROTECTED', 'the file is protected']],
  [FtpNack.FILE_EXISTS, ['FTP_EXISTS', 'the file exists']],
  [FtpNack.UNKNOWN_COMMAND, ['FTP_UNKNOWN_COMMAND', 'the vehicle does not know the command']],
])

/**
 * The error a Nack stands for.
 *
 * @param what what was being done, for the message
 * @param p the Nack
 * @returns the error
 */
export function errorOfNack(what: string, p: FtpPacket): FtpError {
  const err = byteAt(p.data, 0)
  const errno = byteAt(p.data, 1)
  if (err === FtpNack.FAIL_ERRNO) {
    return new FtpError('FTP_ERRNO', `${what}: failed with errno ${errno}`, errno)
  }
  const [code, text] = NACK_ERRORS.get(err) ?? ['FTP_FAILED', `refused (error ${err})`]

  return new FtpError(code, `${what}: ${text}`)
}

/** One entry of a directory listing. */
export class FtpEntry {
  /**
   * An entry.
   *
   * @param name its name
   * @param directory whether it is a directory (else a file)
   * @param size the size of a file, in bytes; 0 for a directory
   * @param time when a file was made (seconds since 1970), if the vehicle gives it; null when it does not. It is never
   * made up.
   */
  constructor(readonly name: string, readonly directory: boolean, readonly size: number, readonly time: number | null = null) {}
}

/**
 * The entries one reply of ListDirectory carries, and how many entries it stood for (the next request skips that many
 * more than the ones before): a skip entry (`S`) and "." and ".." count, and are not returned.
 */
export class FtpListing {
  /**
   * A page.
   *
   * @param entries the entries
   * @param count how many entries it stood for
   */
  constructor(readonly entries: FtpEntry[], readonly count: number) {}
}

/**
 * The number written in `text` with digits only, or -1 when it is not one (or is empty, or does not fit 32 bits).
 *
 * @param text the text
 * @returns the number
 */
function digitsOf(text: string): number {
  if (!/^\d{1,10}$/u.test(text)) {
    return -1
  }
  const n = Number(text)

  return n > 4294967295 ? -1 : n
}

/** How a UTF-8 lead byte begins a character: the bytes after it, the least code point it may stand for, its bits. */
interface Lead {
  lo: number
  hi: number
  n: number
  least: number
  mask: number
}

const LEADS: Lead[] = [
  { lo: 0x00, hi: 0x7F, n: 0, least: 0, mask: 0x7F },
  { lo: 0xC2, hi: 0xDF, n: 1, least: 0x80, mask: 0x1F },
  { lo: 0xE0, hi: 0xEF, n: 2, least: 0x800, mask: 0x0F },
  { lo: 0xF0, hi: 0xF4, n: 3, least: 0x10000, mask: 0x07 },
]

/**
 * The code point of the character at `i`, or -1 when a continuation byte isn't one.
 *
 * @param b the bytes
 * @param i where the character starts
 * @param lead its lead byte's kind
 * @returns the code point
 */
function codePointAt(b: Uint8Array, i: number, lead: Lead): number {
  let cp = byteAt(b, i) & lead.mask
  for (let k = 1; k <= lead.n; k++) {
    const cc = byteAt(b, i + k)
    if ((cc & 0xC0) !== 0x80) {
      return -1
    }
    cp = (cp << 6) | (cc & 0x3F)
  }

  return cp
}

/**
 * Whether a code point is one a character may be: not overlong, not a surrogate, nothing past U+10FFFF.
 *
 * @param cp the code point
 * @param least the least its length may stand for
 * @returns true when it may
 */
function validCodePoint(cp: number, least: number): boolean {
  return cp >= least && cp <= 0x10FFFF && (cp < 0xD800 || cp > 0xDFFF)
}

/**
 * The length of the well-formed character at `i`, or 0 when it is not one.
 *
 * @param b the bytes
 * @param i where it starts
 * @returns its length in bytes
 */
function charLength(b: Uint8Array, i: number): number {
  const lead = LEADS.find(l => byteAt(b, i) >= l.lo && byteAt(b, i) <= l.hi)
  if (lead === undefined || i + lead.n >= b.length) {
    return 0
  }

  return validCodePoint(codePointAt(b, i, lead), lead.least) ? lead.n + 1 : 0
}

/**
 * Whether `b` is well-formed UTF-8 (no stray or missing continuation bytes, no overlong forms, no surrogates, nothing
 * past U+10FFFF). A decoder replaces what is not, so that two different names could come out equal: names are checked
 * first.
 *
 * @param b the bytes
 * @returns true when it is
 */
function isUtf8(b: Uint8Array): boolean {
  let i = 0
  while (i < b.length) {
    const n = charLength(b, i)
    if (n === 0) {
      return false
    }
    i += n
  }

  return true
}

/**
 * How many fields an entry of a kind has.
 *
 * @param kind `F` or `D`
 * @param withTime whether the listing has times
 * @returns the count
 */
function wantedFields(kind: string, withTime: boolean): number {
  if (withTime) {
    return 3
  }

  return kind === 'D' ? 1 : 2
}

/**
 * Whether an entry's kind is `F` or `D`, it has a name, and as many fields as the kind has.
 *
 * @param kind its kind
 * @param fields its fields
 * @param withTime whether the listing has times
 * @returns true when they fit
 */
function fieldsFit(kind: string, fields: string[], withTime: boolean): boolean {
  return ['F', 'D'].includes(kind) && fields[0] !== '' && fields.length === wantedFields(kind, withTime)
}

/**
 * Checks the fields of an entry: a kind of `F` or `D`, a name, and as many fields as the kind has.
 *
 * @param text the entry
 * @param kind its kind
 * @param fields its fields
 * @param withTime whether the listing has times
 */
function checkFields(text: string, kind: string, fields: string[], withTime: boolean): void {
  if (!fieldsFit(kind, fields, withTime)) {
    const note = withTime ? ' (with a time)' : ''
    throw new FtpError('FTP_PROTOCOL', `a directory entry that is not one${note}: "${text}"`)
  }
}

/**
 * The time of an entry: 0 is no time.
 *
 * @param mtime seconds since 1970
 * @returns the time, or null
 */
function timeOrNull(mtime: number): number | null {
  return mtime > 0 ? mtime : null
}

/**
 * The size and the time an entry's fields say (-1 for one that is not a number).
 *
 * @param isDir whether it is a directory
 * @param fields its fields
 * @param withTime whether the listing has times
 * @returns the size and the time (0 when the listing has none)
 */
function numbersOf(isDir: boolean, fields: string[], withTime: boolean): [number, number] {
  // (checkFields has made sure the fields are there)
  const [, sizeText, timeText] = fields as [string, string, string]
  if (!withTime) {
    return [isDir ? 0 : digitsOf(sizeText), 0]
  }

  return [digitsOf(sizeText), digitsOf(timeText)]
}

/**
 * The entry its checked fields stand for.
 *
 * @param text the entry, for errors
 * @param kind `F` or `D`
 * @param fields its fields
 * @param withTime whether the listing has times
 * @returns the entry
 */
function entryFrom(text: string, kind: string, fields: string[], withTime: boolean): FtpEntry {
  const [name] = fields as [string]
  const isDir = kind === 'D'
  const [size, mtime] = numbersOf(isDir, fields, withTime)
  if (size < 0 || mtime < 0) {
    throw new FtpError('FTP_PROTOCOL', `a directory entry with a size or a time that is not a number: "${text}"`)
  }

  return new FtpEntry(name, isDir, Math.max(size, 0) * Number(!isDir), timeOrNull(mtime))
}

/**
 * One entry of a listing, as ListDirectory writes it (`withTime` false) or ArduPilot's ListDirectoryWithTime:
 - ListDirectory: `F<name>\t<size>`, `D<name>`, `S` (to be skipped);
 - ListDirectoryWithTime: `F<name>\t<size>\t<mtime>`, `D<name>\t0\t<mtime>`, `S` (ArduPilot writes it for a name with
 a tab in it).
 * The mtime is seconds since 1970; 0 means the vehicle has no time for it, which is no time (null), not 1970. The
 * directory itself and its parent (".", "..") give null too. Anything else, including a field too many or too few, is
 * an `FTP_PROTOCOL` error: in a plain listing a name with a tab in it would read as a size and a time, so a third field
 * there is refused, not believed.
 *
 * @param text the entry
 * @param withTime whether the listing has times
 * @returns the entry, or null for one that is counted and not returned
 */
function entryOf(text: string, withTime: boolean): FtpEntry | null {
  const kind = text.slice(0, 1)
  if (kind === 'S') {
    return null
  }
  const fields = text.slice(1).split('\t')
  checkFields(text, kind, fields, withTime)

  // "." and ".." (a real vehicle lists them) are the directory and its parent, not content: counted, not returned.
  if (fields[0] === '.' || fields[0] === '..') {
    return null
  }

  return entryFrom(text, kind, fields, withTime)
}

/**
 * The first `max` bytes of `b` in hex, two digits each, separated by spaces ("46 61 00 ..."), with how many there are
 * in all.
 *
 * @param b the bytes
 * @param max how many to show
 * @returns the text
 */
export function hexOf(b: Uint8Array, max = 64): string {
  const shown = Math.min(b.length, max)
  const out = [...b.subarray(0, shown)].map(v => v.toString(16).padStart(2, '0')).join(' ')

  return `${b.length} bytes: ${out}${b.length > shown ? ' ...' : ''}`
}

/**
 * The bytes of the entries of a page, empty ones left out, and how many bytes are left after the last NUL.
 *
 * Empty entries (a NUL byte with nothing before it) are not entries and are not counted (the offset of the next page
 * counts entries): Copter-4.7.2 ends every entry with two NUL bytes ("D.\0\0D..\0\0"), and an older server fills the
 * rest of the packet with zeros. A name cannot be empty, so there is nothing else an empty entry could be.
 *
 * @param data the page
 * @returns the entries and the rest
 */
function entryBytes(data: Uint8Array): { parts: Uint8Array[], rest: number } {
  const parts: Uint8Array[] = []
  let start = 0
  for (let i = data.indexOf(0); i >= 0; i = data.indexOf(0, start)) {
    if (i > start) {
      parts.push(data.slice(start, i))
    }
    start = i + 1
  }

  return { parts, rest: data.length - start }
}

/**
 * The text of an entry's bytes (an `FTP_PROTOCOL` FtpError when they're not UTF-8).
 *
 * @param bytes the bytes
 * @returns the text
 */
function entryText(bytes: Uint8Array): string {
  if (!isUtf8(bytes)) {
    throw new FtpError('FTP_PROTOCOL', 'a directory entry that is not UTF-8 text')
  }

  return new TextDecoder().decode(bytes)
}

/**
 * The entries of a page.
 *
 * @param data the page
 * @param withTime whether the listing has times
 * @returns the page
 */
function parseEntries(data: Uint8Array, withTime: boolean): FtpListing {
  const { parts, rest } = entryBytes(data)
  const entries: FtpEntry[] = []
  for (const bytes of parts) {
    const entry = entryOf(entryText(bytes), withTime)
    if (entry !== null) {
      entries.push(entry)
    }
  }

  if (rest > 0) {
    throw new FtpError('FTP_PROTOCOL', `a directory listing that ends in the middle of an entry (${rest} bytes)`)
  }

  return new FtpListing(entries, parts.length)
}

/**
 * The entries in the data of a ListDirectory (`withTime` false) or ListDirectoryWithTime reply: each ends with a NUL
 * byte (one that does not is cut off, and an error), and each name is well-formed UTF-8 (else an error). A page that
 * cannot be read is an `FTP_PROTOCOL` FtpError that carries the bytes of the page (the first 64, in hex), so that a log
 * of it says how the server frames its entries.
 *
 * @param data the reply's data
 * @param withTime whether the listing has times
 * @returns the page
 */
export function parseListing(data: Uint8Array, withTime = false): FtpListing {
  try {
    return parseEntries(data, withTime)
  } catch (error) {
    if (error instanceof FtpError) {
      throw new FtpError(error.code, `${error.message} [the page, ${hexOf(data)}]`, error.errno)
    }
    throw error
  }
}

/** The most entries `listDirectory` takes from one directory: a vehicle that never ends a listing cannot fill the memory. */
export const FTP_MAX_ENTRIES = 10_000

/** How an FTP client works. */
export interface FtpOptions {
  /**
   * The sequence number it goes on from (default 0). A vehicle answers a request with the number of the one before from its
   * cache, whatever is asked: a client that follows another must go on from where that one was.
   */
  seq?: number
  /** How long to wait for one reply (default 1000 ms). */
  timeoutMs?: number
  /** How many times to ask again (default 3). */
  retries?: number
  /**
   * How many bytes every read asks for (default 239, the most a packet carries). A file may fix its read size at the
   * first read (the packed parameter file does): every read of one open file uses this one size.
   */
  readSize?: number
  /** The session this client uses on the vehicle (1 to 255; default: from the clock, so that two runs differ). */
  session?: number
  /** Cancels the operation that is running: it fails with `FTP_ABORTED`. */
  signal?: AbortSignal | null
}

/** What `FtpClient.call` sends besides the opcode, session and offset, and how it waits. */
export interface FtpCallOptions {
  /** The data (default none). */
  data?: Uint8Array
  /** The size field (default 0). */
  size?: number
  /**
   * What runs after a cancel, to leave the vehicle's session closed: it ignores the cancel, asks once, and waits only
   * briefly (default false).
   */
  quiet?: boolean
  /**
   * For a request the vehicle takes long to answer (the CRC of a big file): how long to wait, asked once (default 0:
   * the client's timeout and retries).
   */
  waitMs?: number
}

/** One request on the wire, and how it is waited for. */
interface Pending {
  message: FileTransferProtocol
  seq: number
  opcode: number
  wait: number
  signal: AbortSignal | null
}

/** What a request carries besides its sequence number and opcode. */
interface RequestFields {
  session: number
  offset: number
  data: Uint8Array
  size: number
}

/**
 * One packet of a request.
 *
 * @param seq its sequence number
 * @param opcode its opcode
 * @param fields its session, offset, data and size
 * @returns the packet
 */
function request(seq: number, opcode: number, fields: RequestFields): FtpPacket {
  const p = new FtpPacket()
  p.seq = seq
  p.session = fields.session
  p.opcode = opcode
  p.size = fields.size
  p.offset = fields.offset
  p.data = fields.data

  return p
}

/**
 * The packet in a message, or null when it isn't one.
 *
 * @param m the message
 * @returns the packet
 */
function packetOrNull(m: FileTransferProtocol): FtpPacket | null {
  try {
    return ftpPacketOf(m)
  } catch {
    return null
  }
}

/**
 * Whether a packet is the reply to the request `seq` / `opcode`: an Ack or Nack for that opcode, with the sequence
 * number the vehicle gives a reply (the request's plus one).
 *
 * @param p the packet
 * @param seq the request's sequence number
 * @param opcode the request's opcode
 * @returns true when it is
 */
function isAnswer(p: FtpPacket, seq: number, opcode: number): boolean {
  return isReplyOpcode(p.opcode) && p.reqOpcode === opcode && p.seq === (seq + 1) % 65536
}

/**
 * Whether `r` answers the request `seq` / `opcode` that went to `target`: an Ack or Nack from it for that opcode, with
 * the sequence number the vehicle gives a reply (the request's plus one).
 *
 * @param r the message
 * @param target the vehicle
 * @param seq the request's sequence number
 * @param opcode the request's opcode
 * @returns true when it does
 */
function answers(r: Received, target: Target, seq: number, opcode: number): boolean {
  const m = r.message
  if (!(m instanceof FileTransferProtocol) || !from(r, target)) {
    return false
  }
  const p = packetOrNull(m)

  return p !== null && isAnswer(p, seq, opcode)
}

/**
 * A value brought into range.
 *
 * @param v the value
 * @param lo the least
 * @param hi the greatest
 * @returns the value
 */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi)
}

/**
 * The message of what was thrown.
 *
 * @param error what was thrown
 * @returns its message
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Whether an error is an FtpError with one of the codes.
 *
 * @param error what was thrown
 * @param codes the codes
 * @returns true when it is
 */
function hasCode(error: unknown, ...codes: string[]): error is FtpError {
  return error instanceof FtpError && codes.includes(error.code)
}

/**
 * The bytes of a path (an `FTP_PROTOCOL` FtpError when a packet can't carry it).
 *
 * @param path the path
 * @returns the bytes
 */
function pathBytes(path: string): Uint8Array {
  const name = new TextEncoder().encode(path)
  if (name.length > FTP_MAX_DATA) {
    throw new FtpError('FTP_PROTOCOL', `the path is ${name.length} bytes: at most ${FTP_MAX_DATA}`)
  }

  return name
}

/**
 * Whether a reply is a Nack with the error `err`.
 *
 * @param r the reply
 * @param err the MAV_FTP_ERR
 * @returns true when it is
 */
function isNack(r: FtpPacket, err: number): boolean {
  return r.opcode === FtpOpcode.NACK && byteAt(r.data, 0) === err
}

/**
 * Throws `e` unless it is the end of a file.
 *
 * @param e the error of a Nack
 */
function endOrThrow(e: FtpError): void {
  if (e.code !== 'FTP_EOF') {
    throw e
  }
}

/** A listing as it is read: the entries so far, the names seen, and how many entries to skip. */
interface Listing {
  all: FtpEntry[]
  seen: Set<string>
  skip: number
  withTime: boolean
  what: string
}

/**
 * Throws `FTP_ABORTED` when the signal has aborted.
 *
 * @param signal the signal (null: a call that ignores the cancel)
 * @param opcode the opcode, for the message
 */
function checkCancel(signal: AbortSignal | null, opcode: number): void {
  if (signal?.aborted) {
    throw new FtpError('FTP_ABORTED', `FTP ${opcode}: cancelled`)
  }
}

/**
 * Adds the entries of a page to a listing; names in a directory are unique, so one seen again is a page that repeats.
 *
 * @param path the directory
 * @param entries the page's entries
 * @param l the listing
 */
function addEntries(path: string, entries: FtpEntry[], l: Listing): void {
  for (const entry of entries) {
    if (l.seen.has(entry.name)) {
      throw new FtpError('FTP_PROTOCOL', `listing ${path}: ${entry.name} twice`)
    }
    l.seen.add(entry.name)
    l.all.push(entry)
  }
}

/** A client for the FTP of one vehicle: one request at a time. `conn.run()` must be running. */
export class FtpClient {
  /** How long to wait for one reply (ms). */
  readonly timeoutMs: number
  /** How many times to ask again. */
  readonly retries: number
  /** How many bytes every read asks for. */
  readonly readSize: number
  /** The session this client uses on the vehicle. */
  readonly session: number
  /** Cancels the operation that is running. */
  readonly signal: AbortSignal | null
  private seq: number
  /** 0: it is not known yet whether the vehicle has ListDirectoryWithTime; 1: it has; 2: it has not (the plain one is used). */
  listMode = 0

  /**
   * A client. Values that cannot work are brought into range, not passed on: a read size over 239 would ask for more
   * than a packet carries (and over 255 wrap in the size byte), 0 reads nothing; a session outside 1 to 255 wraps in its
   * byte; fewer than 0 tries would not even send.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how it works
   */
  constructor(readonly conn: MavLinkConnection, readonly target: Target, options: FtpOptions = {}) {
    const session = 1 + (Date.now() % 255)
    const o = { timeoutMs: 1000, retries: 3, readSize: FTP_MAX_DATA, session, signal: null, seq: 0, ...options }
    this.seq = clamp(o.seq, 0, 65_535)
    this.timeoutMs = clamp(o.timeoutMs, 1, 3_600_000)
    this.retries = clamp(o.retries, 0, 100)
    this.readSize = clamp(o.readSize, 1, FTP_MAX_DATA)
    this.session = clamp(o.session, 1, 255)
    this.signal = o.signal
  }

  /**
   * Whether the client's signal has aborted.
   *
   * @returns true when it has
   */
  aborted(): boolean {
    return this.signal?.aborted ?? false
  }

  /**
   * The sequence number of the next request (for the burst reads of `readFile`, which are answered by many packets).
   *
   * @returns the number
   */
  nextSeq(): number {
    this.seq = (this.seq + 1) % 65536

    return this.seq
  }

  /**
   * Sends a request and waits for its reply, asking again (with the same sequence number) after a timeout. Gives the Ack
   * or the Nack; what a Nack means is for the caller. `FTP_TIMEOUT` when nothing answers, `FTP_ABORTED` when cancelled.
   * A `quiet` call is what runs after a cancel, to leave the vehicle's session closed: it ignores the cancel, asks once,
   * and waits only briefly.
   *
   * @param opcode the opcode
   * @param session the session
   * @param offset the offset
   * @param more the data, the size, and how to wait
   * @returns the reply
   */
  async call(opcode: number, session: number, offset: number, more: FtpCallOptions = {}): Promise<FtpPacket> {
    const o = { data: new Uint8Array(0), size: 0, quiet: false, waitMs: 0, ...more }
    const seq = this.nextSeq()
    const message = ftpMessage(this.target, request(seq, opcode, { session, offset, data: o.data, size: o.size }))
    const { tries, wait, signal } = this.plan(o.quiet, o.waitMs)
    const pending: Pending = { message, seq, opcode, wait, signal }
    for (let attempt = 0; attempt <= tries; attempt++) {
      checkCancel(signal, opcode)
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      const p = await this.once(pending)
      if (p !== null) {
        return p
      }
    }
    checkCancel(signal, opcode)
    const { system, component } = this.target
    throw new FtpError('FTP_TIMEOUT', `no answer to FTP ${opcode} from ${system}/${component} after ${tries + 1} tries`)
  }

  /**
   * How a call is asked: a request with its own wait (`waitMs`) is asked once (the whole wait is bounded, not that many
   * times); `waitMs` is for a request the vehicle takes long to answer (the CRC of a big file); a quiet call is always
   * brief, asked once, and ignores the cancel.
   *
   * @param quiet whether it is quiet
   * @param waitMs its own wait, or 0
   * @returns the retries, the wait and the signal it heeds
   */
  private plan(quiet: boolean, waitMs: number): { tries: number, wait: number, signal: AbortSignal | null } {
    if (quiet) {
      return { tries: 0, wait: Math.min(this.timeoutMs, 500), signal: null }
    }

    const { signal } = this

    return waitMs > 0 ? { tries: 0, wait: waitMs, signal } : { tries: this.retries, wait: this.timeoutMs, signal }
  }

  /**
   * Sends the request once and waits for its reply.
   *
   * @param c the request
   * @returns the reply, or null when none came
   */
  private async once(c: Pending): Promise<FtpPacket | null> {
    const reply = this.conn.waitFor(r => answers(r, this.target, c.seq, c.opcode), c.wait, c.signal)
    try {
      await this.conn.send(c.message)
    } catch (error) {
      throw new FtpError('FTP_PROTOCOL', `FTP ${c.opcode}: could not send (${messageOf(error)})`)
    }
    const m = (await reply)?.message

    return m instanceof FileTransferProtocol ? ftpPacketOf(m) : null
  }

  /**
   * Closes every session this system and component have on the vehicle over this link: not only this client's, but
   * those of any other `FtpClient` of the same connection too (the vehicle keys sessions by system, component and
   * channel). The vehicle always acks it: done first, so that a session a crashed earlier run left open cannot make
   * `open` fail with `FTP_NO_SESSIONS`.
   */
  async reset(): Promise<void> {
    const r = await this.call(FtpOpcode.RESET_SESSIONS, 0, 0)
    if (r.opcode === FtpOpcode.NACK) {
      throw errorOfNack('resetting the FTP sessions', r)
    }
  }

  /**
   * Opens `path` for reading. A vehicle that has no session free is reset, and asked once more.
   *
   * @param path the path
   * @returns the size the vehicle gives (an estimate, for a file it makes up as it goes)
   */
  async open(path: string): Promise<number> {
    const name = pathBytes(path)
    let r = await this.call(FtpOpcode.OPEN_FILE_RO, this.session, 0, { data: name, size: name.length })
    if (isNack(r, FtpNack.NO_SESSIONS_AVAILABLE)) {
      await this.reset()
      r = await this.call(FtpOpcode.OPEN_FILE_RO, this.session, 0, { data: name, size: name.length })
    }
    if (r.opcode === FtpOpcode.NACK) {
      throw errorOfNack(`opening ${path}`, r)
    }
    // The Ack carries the file's size in 4 bytes: one that does not is not an answer to this request.
    if (r.data.length < 4) {
      throw new FtpError('FTP_PROTOCOL', `opening ${path}: the reply has ${r.data.length} bytes, the size needs 4`)
    }

    return readUint(r.data, 0, 4)
  }

  /**
   * The `readSize` bytes at `offset` of the open file (fewer at its end).
   *
   * @param offset where
   * @returns the bytes, or null at the end of the file
   */
  async read(offset: number): Promise<Uint8Array | null> {
    const r = await this.call(FtpOpcode.READ_FILE, this.session, offset, { size: this.readSize })
    if (r.opcode === FtpOpcode.NACK) {
      endOrThrow(errorOfNack(`reading at ${offset}`, r))

      return null
    }
    if (r.offset !== offset) {
      throw new FtpError('FTP_PROTOCOL', `asked for the bytes at ${offset}, got the ones at ${r.offset}`)
    }
    // The end of a file is a Nack, never an empty Ack: an empty one would leave a loop over the offsets where it is, for good.
    if (r.data.length === 0) {
      throw new FtpError('FTP_PROTOCOL', `asked for the bytes at ${offset}, got none and no end of file`)
    }

    return r.data
  }

  /**
   * The entries of the directory `path` ("/APM/LOGS", no trailing slash needed), in the order the vehicle gives them, in
   * pages: each request skips the entries already read (the offset). An empty directory is an empty list; a path that is
   * not a directory fails as the vehicle says (`FTP_NOT_FOUND`, `FTP_ERRNO`). A reply with no entries and no end of
   * listing, a name twice (a page that repeats), a name that is not UTF-8, or a listing longer than `FTP_MAX_ENTRIES` is
   * `FTP_PROTOCOL`.
   *
   * Times: ArduPilot gives them to its own ListDirectoryWithTime (opcode 16) only, never to ListDirectory (3). So that
   * is asked first; a vehicle that does not take it is asked with the plain one, and the client remembers that. "Does
   * not take it" is a Nack UNKNOWN_COMMAND, and also a Nack FAIL: the firmware that CI builds (Copter-4.7.2) answers the
   * opcode it has no code for with Fail. An entry has a time only when the vehicle gave one (a 0 is no time).
   *
   * A listing begins with a ResetSessions. That closes EVERY session this system and component have on the vehicle over
   * this link, those of other `FtpClient`s and of a file that is being read included (a parameter download or an earlier
   * listing may have left one that the vehicle objects to): a caller must not list while another operation of its own is
   * under way on the same link. A plain listing that is answered with Fail is asked once more after another reset. An
   * error names the opcode that was used.
   *
   * The server keeps a listing open (a slot with the session number 0) for a while: it is ended with a terminate after
   * the last page, and also after a failure or a cancel.
   *
   * @param path the directory
   * @returns the entries
   */
  async listDirectory(path: string): Promise<FtpEntry[]> {
    const name = pathBytes(path)

    const entries = await this.inSlot(async () => {
      await this.resetQuietly()

      return this.listWithOrWithoutTime(path, name)
    })

    return entries
  }

  /**
   * Runs `work`, then ends the slot (session 0) the vehicle keeps for it, also after a failure or a cancel.
   *
   * @param work the work
   * @returns what it gives
   */
  private async inSlot<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } finally {
      await this.endSession(0)
    }
  }

  /**
   * Closes the sessions this client has on the vehicle; a vehicle that does not answer is left to the listing to say so
   * (only a cancel is passed on).
   */
  private async resetQuietly(): Promise<void> {
    try {
      await this.reset()
    } catch (error) {
      if (!(error instanceof FtpError) || error.code === 'FTP_ABORTED') {
        throw error
      }
    }
  }

  /**
   * The listing, with times where the vehicle has them.
   *
   * @param path the directory
   * @param name its bytes
   * @returns the entries
   */
  private async listWithOrWithoutTime(path: string, name: Uint8Array): Promise<FtpEntry[]> {
    const entries = this.listMode === 2 ? null : await this.listWithTime(path, name)

    return entries ?? this.listPlain(path, name)
  }

  /**
   * The listing with ListDirectoryWithTime, or null when the vehicle does not take it (then the plain one is used from
   * now on).
   *
   * @param path the directory
   * @param name its bytes
   * @returns the entries, or null
   */
  private async listWithTime(path: string, name: Uint8Array): Promise<FtpEntry[] | null> {
    try {
      const entries = await this.listPages(path, name, FtpOpcode.LIST_DIRECTORY_WITH_TIME)
      this.listMode = 1

      return entries
    } catch (error) {
      // An opcode the firmware has no code for: Nack UNKNOWN_COMMAND, or Fail (Copter-4.7.2 answers that way).
      if (!hasCode(error, 'FTP_UNKNOWN_COMMAND', 'FTP_FAILED')) {
        throw error
      }
    }
    this.listMode = 2
    await this.resetQuietly()

    return null
  }

  /**
   * The plain listing; a Fail is asked again once, after a reset of the sessions.
   *
   * @param path the directory
   * @param name its bytes
   * @returns the entries
   */
  private async listPlain(path: string, name: Uint8Array): Promise<FtpEntry[]> {
    try {
      return await this.listPages(path, name, FtpOpcode.LIST_DIRECTORY)
    } catch (error) {
      if (!hasCode(error, 'FTP_FAILED')) {
        throw error
      }
    }
    await this.resetQuietly()

    return this.listPages(path, name, FtpOpcode.LIST_DIRECTORY)
  }

  /**
   * All the pages of a listing, asked with `opcode` (ListDirectory or ListDirectoryWithTime).
   *
   * @param path the directory
   * @param name its bytes
   * @param opcode the opcode
   * @returns the entries
   */
  private async listPages(path: string, name: Uint8Array, opcode: number): Promise<FtpEntry[]> {
    const withTime = opcode === FtpOpcode.LIST_DIRECTORY_WITH_TIME
    const what = withTime ? 'ListDirectoryWithTime' : 'ListDirectory'
    const l: Listing = { all: [], seen: new Set<string>(), skip: 0, withTime, what }
    let more = true
    while (more) {
      // eslint-disable-next-line no-await-in-loop -- one page after the other
      more = await this.nextPage(path, name, opcode, l)
    }

    return l.all
  }

  /**
   * Reads the next page of a listing.
   *
   * @param path the directory
   * @param name its bytes
   * @param opcode the opcode
   * @param l the listing so far
   * @returns false at the end of the listing
   */
  private async nextPage(path: string, name: Uint8Array, opcode: number, l: Listing): Promise<boolean> {
    const r = await this.call(opcode, 0, l.skip, { data: name, size: name.length })
    if (r.opcode === FtpOpcode.NACK) {
      endOrThrow(errorOfNack(`listing ${path} with ${l.what}`, r))

      return false
    }
    const page = parseListing(r.data, l.withTime)
    if (page.count === 0) {
      const bytes = hexOf(r.data)
      const text = `listing ${path}: a reply with no entry at ${l.skip} and no end of listing [the page, ${bytes}]`
      throw new FtpError('FTP_PROTOCOL', text)
    }
    addEntries(path, page.entries, l)
    l.skip += page.count

    if (l.skip > FTP_MAX_ENTRIES) {
      throw new FtpError('FTP_PROTOCOL', `listing ${path}: more than ${FTP_MAX_ENTRIES} entries`)
    }

    return true
  }

  /**
   * The CRC-32 of the file `path`, computed by the vehicle (CalcFileCRC32; see `Crc32` for which CRC-32 it is). The
   * vehicle reads the whole file to compute it, so a big one takes a while: `waitMs` is how long to wait for the answer
   * (default 30 s). It is asked ONCE (a request that is asked again after each wait would take (retries + 1) times as
   * long), so a lost request or reply is an `FTP_TIMEOUT` after `waitMs`. `FTP_UNKNOWN_COMMAND` from a vehicle that
   * cannot do it; `FTP_NOT_FOUND` or `FTP_ERRNO` for a file that is not there. The server keeps a slot (the session
   * number 0) for the request for a while: it is ended with a terminate afterwards, also after a failure.
   *
   * @param path the file
   * @param waitMs how long to wait for the answer
   * @returns the CRC
   */
  async calcCrc32(path: string, waitMs = 30_000): Promise<number> {
    const name = pathBytes(path)
    const r = await this.inSlot(() => this.askCrc(name, waitMs))
    if (r.opcode === FtpOpcode.NACK) {
      throw errorOfNack(`the CRC of ${path}`, r)
    }
    if (r.data.length < 4) {
      throw new FtpError('FTP_PROTOCOL', `the CRC of ${path}: the reply has ${r.data.length} bytes, the CRC needs 4`)
    }

    return readUint(r.data, 0, 4)
  }

  /**
   * Asks for the CRC; a Fail is asked once more after a reset of the sessions (one this client left may be what the
   * vehicle objects to).
   *
   * @param name the path's bytes
   * @param waitMs how long to wait
   * @returns the reply
   */
  private async askCrc(name: Uint8Array, waitMs: number): Promise<FtpPacket> {
    const more = { data: name, size: name.length, waitMs }
    const ask = (): Promise<FtpPacket> => this.call(FtpOpcode.CALC_FILE_CRC32, 0, 0, more)
    const r = await ask()
    if (!isNack(r, FtpNack.FAIL)) {
      return r
    }
    await this.resetQuietly()

    return ask()
  }

  /**
   * Ends this client's session on the vehicle. Always call it when done, also after an error or a cancel (it is sent
   * after a cancel too: once, and it waits at most half a second), and it never throws: a vehicle that does not answer
   * has closed the session (it kills an idle one itself).
   */
  async terminate(): Promise<void> {
    await this.endSession(this.session)
  }

  /**
   * Ends session `id` on the vehicle: once, quietly (it ignores a cancel and waits at most half a second), and never
   * throws.
   *
   * @param id the session
   */
  private async endSession(id: number): Promise<void> {
    try {
      await this.call(FtpOpcode.TERMINATE_SESSION, id, 0, { quiet: true })
    } catch {
      // a vehicle that does not answer has closed the session
    }
  }
}
