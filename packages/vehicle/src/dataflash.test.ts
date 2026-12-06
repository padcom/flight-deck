// The DataFlash reader and its test encoder: every field character, chunking, units, damaged and hostile input.
import { expect, it } from 'vitest'
import { MemoryStream, readF64 } from '@flight-deck/mavlink'
import {
  DF_FMT_LENGTH, DF_FMT_TYPE, DataFlashReader, DfDecoder, DfEncoder, type DfMessage, PROBLEMS_KEPT, indexLog,
} from './dataflash'

const ALL = 'QbBhHiIfdnNZ'
const LABELS = 'TimeUS,A,B,C,D,E,F,G,H,I,J,K'
const MORE = 'QcCeELMqQ'
const MORE_LABELS = 'TimeUS,L,M,N,O,P,Q,R,S'

/**
 * Whether two numbers are within 1e-7.
 *
 * @param a one
 * @param b the other
 * @returns true when they are
 */
function near(a: number | null | undefined, b: number): boolean {
  return Math.abs((a ?? Number.NaN) - b) < 0.0000001
}

/**
 * Every message the decoder has whole.
 *
 * @param d the decoder
 * @returns the messages
 */
function drain(d: DfDecoder): DfMessage[] {
  const out: DfMessage[] = []
  for (let m = d.next(); m !== null; m = d.next()) {
    out.push(m)
  }

  return out
}

/**
 * The messages of a whole log, pushed in chunks of `chunk` bytes.
 *
 * @param log the log
 * @param chunk the chunk size
 * @returns the messages
 */
function readAll(log: Uint8Array, chunk: number): DfMessage[] {
  const d = new DfDecoder()
  const out: DfMessage[] = []
  for (let at = 0; at < log.length; at += chunk) {
    d.push(log.slice(at, at + chunk))
    out.push(...drain(d))
  }
  d.finish()

  return out
}

/**
 * Two types that between them have every field character (a format is at most 16 of them).
 *
 * @returns the encoder
 */
function allFieldsEncoder(): DfEncoder {
  const e = new DfEncoder()
  expect(e.define(129, 'TST', ALL, LABELS)).toBe(true)
  expect(e.define(130, 'TS2', MORE, MORE_LABELS)).toBe(true)

  return e
}

/**
 * A message of each of the two types: 2 messages.
 *
 * @param e the encoder
 * @param t the time
 */
function sample(e: DfEncoder, t: number): void {
  const texts = ['', '', '', '', '', '', '', '', '', 'abc', 'sixteen chars...', 'a longer text of the 64 that fits']
  expect(e.add(129, [t, -5, 200, -1234, 54_321, -100_000, 4_000_000_000, 1.5, 2.25, 0, 0, 0], texts)).toBe(true)
  const nums = [t, -12.34, 123.45, -1000.5, 4_000_000.25, 47.123_456_7, 5, -9_000_000_000, 9_000_000_000]
  expect(e.add(130, nums, Array.from({ length: 9 }, () => ''))).toBe(true)
}

/**
 * `n` empty texts.
 *
 * @param n how many
 * @returns the texts
 */
function blanks(n: number): string[] {
  return Array.from({ length: n }, () => '')
}

/**
 * Checks the scaled fields of the second sample type.
 *
 * @param n the message
 */
function checkScaled(n: DfMessage): void {
  expect(n.format.name).toBe('TS2')
  expect(near(n.nums[1], -12.34)).toBe(true)
  expect(near(n.nums[2], 123.45)).toBe(true)
  expect(near(n.nums[3], -1000.5)).toBe(true)
  expect(near(n.nums[4], 4_000_000.25)).toBe(true)
  expect(near(n.nums[5], 47.123_456_7)).toBe(true)
  expect(n.nums[6]).toBe(5)
  expect(n.nums[7]).toBe(-9_000_000_000)
  expect(n.nums[8]).toBe(9_000_000_000)
}

it('reads every field character the encoder writes', () => {
  const e = allFieldsEncoder()
  sample(e, 123_456_789)
  const messages = readAll(e.bytes(), 1000)
  // The two FMTs it defined, and the two messages.
  expect(messages.length).toBe(4)
  expect(messages[0]!.format.name).toBe('FMT')
  expect(messages[0]!.text('Name')).toBe('TST')
  expect(messages[0]!.text('Format')).toBe(ALL)
  expect(messages[1]!.text('Name')).toBe('TS2')
  const m = messages[2]!
  expect(m.format.name).toBe('TST')
  expect(m.nums.slice(0, 9)).toEqual([123_456_789, -5, 200, -1234, 54_321, -100_000, 4_000_000_000, 1.5, 2.25])
  expect(m.texts.slice(9)).toEqual(['abc', 'sixteen chars...', 'a longer text of the 64 that fits'])
  // By name.
  expect(m.num('C')).toBe(-1234)
  expect(m.num('NoSuchField')).toBeNull()
  expect(m.timeUs()).toBe(123_456_789)
  // c C e E are 0.01 of the count, L is 1e-7 of it.
  checkScaled(messages[3]!)
})

it('reads the same whatever the chunking', () => {
  const e = allFieldsEncoder()
  for (let i = 0; i < 20; i++) {
    sample(e, i * 1000)
  }
  const log = e.bytes()
  const whole = readAll(log, log.length)
  expect(whole.length).toBe(42)

  for (const chunk of [1, 2, 3, 7, 89, 100, 255, 256]) {
    const parts = readAll(log, chunk)
    expect(parts.map(p => [p.offset, p.timeUs()])).toEqual(whole.map(p => [p.offset, p.timeUs()]))
  }
  expect(whole[1]!.offset).toBe(DF_FMT_LENGTH)
})

it('holds a message, not the file', () => {
  const e = allFieldsEncoder()
  for (let i = 0; i < 2000; i++) {
    sample(e, i * 10)
  }
  const log = e.bytes()
  const d = new DfDecoder()
  let most = 0
  for (let at = 0; at < log.length; at += 500) {
    d.push(log.slice(at, at + 500))
    drain(d)
    most = Math.max(most, d.held())
  }
  d.finish()
  expect(d.messages).toBe(4002)
  // What waits is part of one message: less than the longest there can be.
  expect(most < 255).toBe(true)
  expect(d.problems.count).toBe(0)
})

it('knows the time of a message: TimeUS, or TimeMS in microseconds, or none', () => {
  const e = new DfEncoder()
  expect(e.define(130, 'MS', 'IB', 'TimeMS,V')).toBe(true)
  expect(e.define(131, 'NOTM', 'BB', 'A,B')).toBe(true)
  expect(e.add(130, [1500, 3], ['', ''])).toBe(true)
  expect(e.add(131, [1, 2], ['', ''])).toBe(true)
  const m = readAll(e.bytes(), 50)
  expect(m[2]!.timeUs()).toBe(1_500_000)
  expect(m[3]!.timeUs()).toBe(-1)
})

it('takes note of units and multipliers (FMTU, UNIT, MULT)', () => {
  const e = new DfEncoder()
  expect(e.define(130, 'FMTU', 'QBNN', 'TimeUS,FmtType,UnitIds,MultIds')).toBe(true)
  expect(e.define(131, 'UNIT', 'QbZ', 'TimeUS,Id,Label')).toBe(true)
  expect(e.define(132, 'MULT', 'Qbd', 'TimeUS,Id,Mult')).toBe(true)
  expect(e.define(133, 'ATT', 'QcC', 'TimeUS,Roll,Yaw')).toBe(true)
  // 'd' (0x64) is degrees, 's' seconds; '-' no multiplier, 'B' is 0.01.
  expect(e.add(131, [0, 100, 0], ['', '', 'deg'])).toBe(true)
  expect(e.add(131, [0, 115, 0], ['', '', 's'])).toBe(true)
  expect(e.add(132, [0, 66, 0.01], ['', '', ''])).toBe(true)
  expect(e.add(130, [0, 133, 0, 0], ['', '', 'sdd', '-BB'])).toBe(true)
  expect(e.add(133, [10, 1.5, 359], ['', '', ''])).toBe(true)
  const d = new DfDecoder()
  d.push(e.bytes())
  drain(d)
  const att = d.formats[133]!
  expect(d.tables.unitOf(att.fields[0]!)).toBe('s')
  expect(d.tables.unitOf(att.fields[1]!)).toBe('deg')
  expect(near(d.tables.multOf(att.fields[1]!), 0.01)).toBe(true)
  // No multiplier ('-') is 1.
  expect(near(d.tables.multOf(att.fields[0]!), 1)).toBe(true)
  expect(d.problems.count).toBe(0)
})

/**
 * The definitions ArduPilot (Copter-4.7.2 SITL) wrote in a real log, the ones the screens read: the format and labels
 * as the log has them, the lengths as the log has them.
 *
 * @returns the encoder
 */
function arduPilotDefinitions(): DfEncoder {
  const e = new DfEncoder()
  expect(e.define(72, 'ATT', 'QffffffB', 'TimeUS,DesRoll,Roll,DesPitch,Pitch,DesYaw,Yaw,AEKF')).toBe(true)
  expect(e.define(94, 'GPS', 'QBBIHBcLLeffffB', 'TimeUS,I,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd,GCrs,VZ,Yaw,U'))
    .toBe(true)
  expect(e.define(44, 'XKF1', 'QBccCfffffffccce', 'TimeUS,C,Roll,Pitch,Yaw,VN,VE,VD,dPD,PN,PE,PD,GX,GY,GZ,OH'))
    .toBe(true)
  expect(e.define(121, 'MODE', 'QMBB', 'TimeUS,Mode,ModeNum,Rsn')).toBe(true)

  return e
}

it('reads the definitions ArduPilot writes (captured from a real log)', () => {
  const e = arduPilotDefinitions()
  expect([72, 94, 44, 121].map(t => e.formats[t]!.length)).toEqual([36, 51, 56, 14])
  const gpsValues = [7_000_000, 0, 3, 123_456, 2400, 10, 1.2, -35.363_262_1, 149.165_237_4, 584.17, 0.5, 90, 0.1, 0, 1]
  expect(e.add(94, gpsValues, blanks(15))).toBe(true)
  expect(e.add(121, [8_000_000, 4, 4, 1], blanks(4))).toBe(true)
  const m = readAll(e.bytes(), 33)
  expect(m.length).toBe(6)
  const gps = m[4]!
  expect(gps.format.name).toBe('GPS')
  expect(near(gps.num('Lat'), -35.363_262_1)).toBe(true)
  expect(near(gps.num('Lng'), 149.165_237_4)).toBe(true)
  expect(near(gps.num('Alt'), 584.17)).toBe(true)
  expect(near(gps.num('HDop'), 1.2)).toBe(true)
  expect(gps.num('NSats')).toBe(10)
  expect(gps.timeUs()).toBe(7_000_000)
  expect(m[5]!.num('Mode')).toBe(4)
  expect(m[5]!.timeUs()).toBe(8_000_000)
})

/**
 * The raw IMU batch of ArduPilot (AP_InertialSensor_Backend, "ISBH" and "ISBD"): a header for a batch, and data
 * messages that carry 32 int16 for each axis.
 *
 * @returns the encoder, with a header and two batches
 */
function batchLog(): DfEncoder {
  const e = new DfEncoder()
  expect(e.define(150, 'ISBH', 'QHBBHHQf', 'TimeUS,N,type,instance,mul,smp_cnt,SampleUS,smp_rate')).toBe(true)
  expect(e.define(151, 'ISBD', 'QHHaaa', 'TimeUS,N,seqno,x,y,z')).toBe(true)
  expect(e.formats[151]!.length).toBe(3 + 8 + 2 + 2 + 3 * 64)
  expect(e.formats[150]!.length).toBe(31)
  expect(e.formats[151]!.hasArrays).toBe(true)
  expect(e.formats[150]!.hasArrays).toBe(false)
  e.add(150, [1000, 1, 0, 0, 1, 64, 1000, 1000], blanks(8))
  const x = Array.from({ length: 32 }, (_, i) => i * 100 - 1600)
  const y = Array.from({ length: 32 }, (_, i) => -i)
  const z = Array.from({ length: 32 }, (_, i) => 32_767 - i)
  e.add(151, [2000, 1, 0, 0, 0, 0], blanks(6), [[], [], [], x, y, z])
  // A short array is padded with zeros.
  e.add(151, [3000, 1, 1, 0, 0, 0], blanks(6), [[], [], [], [5, -6], [], []])

  return e
}

it('reads the arrays of a batch of samples (ISBH and ISBD: int16[32] for each axis)', () => {
  const e = batchLog()
  for (const chunk of [1, 17, 1000]) {
    const m = readAll(e.bytes(), chunk)
    expect(m.length).toBe(5)
    const batch = m[3]!
    expect(batch.format.name).toBe('ISBD')
    expect(batch.list('x')!.length).toBe(32)
    expect([batch.list('x')![0], batch.list('x')![31], batch.list('y')![31], batch.list('z')![0]])
      .toEqual([-1600, 1500, -31, 32_767])
    expect(batch.timeUs()).toBe(2000)
    expect(m[4]!.list('x')!.slice(0, 3)).toEqual([5, -6, 0])
    // Not an array, or not a field: none. The header has no arrays at all.
    expect(batch.list('seqno')).toBeNull()
    // An array has no single value: num() is not found for it (a chart of it would be made-up zeros).
    expect(batch.num('x')).toBeNull()
    expect(batch.num('seqno')).toBe(0)
    expect(batch.list('nothing')).toBeNull()
    expect(m[2]!.list('N')).toBeNull()
    expect(m[2]!.lists.length).toBe(0)
  }
})

it('skips garbage and unknown types, and goes on with what it can read', () => {
  const e = allFieldsEncoder()
  sample(e, 1000)
  e.raw(Uint8Array.of(1, 2, 3, 0xA3, 0x95, 0xFE, 0xA3))
  sample(e, 2000)
  e.raw(Uint8Array.of(0xA3))
  const log = e.bytes()
  const d = new DfDecoder()
  d.push(log)
  const times = drain(d).filter(m => m.format.name === 'TST').map(m => m.timeUs())
  d.finish()
  expect(times.join(',')).toBe('1000,2000')
  expect(d.problems.unknownTypes).toBe(1)
  expect(d.problems.skipped > 0).toBe(true)
  // Every byte is a message or a skipped byte.
  const inMessages = readAll(log, 7).reduce((sum, m) => sum + m.format.length, 0)
  expect(inMessages + d.problems.skipped).toBe(log.length)
})

/**
 * Three FMTs that are refused: a field character that is not known, a length that is not the fields', FMT redefined.
 *
 * @returns their bytes
 */
function badFmts(): Uint8Array[] {
  const bad = new Uint8Array(3 + 86)
  bad.set([0xA3, 0x95, 128, 131, 12, 0x42], 0)
  bad.set([0x51, 0x24], 9)
  const wrongLength = bad.slice()
  wrongLength.set([132, 99], 3)
  wrongLength.set([0x42, 0], 9)
  const redefined = bad.slice()
  redefined.set([128, 12], 3)
  redefined.set([0x42, 0], 9)

  return [bad, wrongLength, redefined]
}

it('refuses formats that do not add up, and a redefined FMT', () => {
  const e = new DfEncoder()
  expect(e.define(130, 'OK', 'QB', 'TimeUS,A')).toBe(true)

  for (const b of badFmts()) {
    e.raw(b)
  }
  const d = new DfDecoder()
  d.push(e.bytes())
  drain(d)
  expect(d.problems.badFormats).toBe(3)
  expect(d.formats[131]).toBeNull()
  expect(d.formats[132]).toBeNull()
  expect(d.formats[DF_FMT_TYPE]!.length).toBe(DF_FMT_LENGTH)
  expect(d.problems.notes.length).toBe(3)
})

/**
 * Not-a-number, infinity and a number no int holds, as a log can say them in an f64.
 *
 * @returns the numbers
 */
function oddNumbers(): number[] {
  const nan = readF64(Uint8Array.of(0, 0, 0, 0, 0, 0, 0xF8, 0x7F), 0)
  const inf = readF64(Uint8Array.of(0, 0, 0, 0, 0, 0, 0xF0, 0x7F), 0)
  const negInf = readF64(Uint8Array.of(0, 0, 0, 0, 0, 0, 0xF0, 0xFF), 0)

  return [nan, inf, negInf, 1.0e300, -1.0e300, 9.3e18, 1000]
}

it('does not stop on a time that is not an int (2^63 and over)', () => {
  const e = new DfEncoder()
  expect(e.define(130, 'BIG', 'Q', 'TimeUS')).toBe(true)
  expect(e.define(131, 'MS', 'IB', 'TimeMS,V')).toBe(true)
  expect(e.add(130, [0], [''])).toBe(true)
  expect(e.add(131, [4_294_967_295, 0], ['', ''])).toBe(true)
  const patched = e.bytes()
  // The Q is 2^63, then all ones: not an int in either case.
  const at = 2 * DF_FMT_LENGTH + 3
  for (const value of [
    [0, 0, 0, 0, 0, 0, 0, 0x80],
    [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF],
    [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x7F],
  ]) {
    patched.set(value, at)
    const m = readAll(patched, 50)
    expect(m.length).toBe(4)
    expect(m[2]!.timeUs()).toBe(-1)
    // A time in milliseconds that fits is still a time.
    expect(m[3]!.timeUs()).toBe(4_294_967_295_000)
  }
})

/**
 * A log whose UNIT, MULT and FMTU say `odd` where an id or a multiplier goes (the fields that should be bytes are f64
 * here, as a log can make them).
 *
 * @param odd the number
 * @returns the log
 */
function oddTablesLog(odd: number): Uint8Array {
  const e = new DfEncoder()
  expect(e.define(130, 'FMTU', 'QddNN', 'TimeUS,FmtType,Ignore,UnitIds,MultIds')).toBe(true)
  expect(e.define(131, 'UNIT', 'QdZ', 'TimeUS,Id,Label')).toBe(true)
  expect(e.define(132, 'MULT', 'Qdd', 'TimeUS,Id,Mult')).toBe(true)
  expect(e.define(133, 'ATT', 'QB', 'TimeUS,V')).toBe(true)
  expect(e.add(131, [0, odd, 0], ['', '', 'deg'])).toBe(true)
  expect(e.add(132, [0, odd, 0.01], ['', '', ''])).toBe(true)
  expect(e.add(132, [0, 66, odd], ['', '', ''])).toBe(true)
  expect(e.add(130, [0, odd, 0, 0, 0], ['', '', '', 'd', 'B'])).toBe(true)
  expect(e.add(130, [0, 133, 0, 0, 0], ['', '', '', 'd', 'B'])).toBe(true)
  expect(e.add(133, [1, 2], ['', ''])).toBe(true)

  return e.bytes()
}

it('does not stop on NaN, infinity or 1e300 in UNIT, MULT and FMTU', () => {
  for (const odd of oddNumbers()) {
    const d = new DfDecoder()
    d.push(oddTablesLog(odd))
    const n = drain(d).length
    d.finish()
    // Every message was read; the ones with numbers that mean nothing were noted and did not change the tables.
    expect(n).toBe(4 + 6)
    expect(d.problems.count > 0 || odd === 1000).toBe(true)
    const f = d.formats[133]!
    expect(Number.isNaN(d.tables.multOf(f.fields[0]!))).toBe(false)
    expect(d.tables.unitOf(f.fields[0]!).length < 4).toBe(true)
  }
})

/**
 * A whole FMT message as a log has it.
 *
 * @param defines the type it defines
 * @param length what it says the length is
 * @param name the name
 * @param formatAndLabels the field characters and the labels
 * @returns the bytes
 */
function fmtBytes(defines: number, length: number, name: string, formatAndLabels: [string, string]): Uint8Array {
  const out = new Uint8Array(DF_FMT_LENGTH)
  out.set([0xA3, 0x95, DF_FMT_TYPE, defines, length], 0)
  const text = [name, ...formatAndLabels]
  const starts = [5, 9, 25]
  const widths = [4, 16, 64]
  for (let k = 0; k < 3; k++) {
    out.set(new TextEncoder().encode(text[k]).subarray(0, widths[k]), starts[k])
  }

  return out
}

it('keeps the first definition of a type', () => {
  const e = new DfEncoder()
  expect(e.define(130, 'AAA', 'QB', 'TimeUS,V')).toBe(true)
  e.raw(fmtBytes(130, 12, 'BBB', ['QB', 'TimeUS,W']))
  // The same again is harmless; another layout of the same type is not taken, and later messages are of the first.
  e.raw(fmtBytes(130, 12, 'AAA', ['QB', 'TimeUS,V']))
  e.raw(fmtBytes(130, 20, 'AAA', ['QQ', 'TimeUS,V']))
  expect(e.add(130, [5, 6], ['', ''])).toBe(true)
  const d = new DfDecoder()
  d.push(e.bytes())
  const last = drain(d).at(-1)!
  expect(d.problems.badFormats).toBe(2)
  expect(d.formats[130]!.name).toBe('AAA')
  expect(d.formats[130]!.length).toBe(12)
  expect(last.num('V')).toBe(6)
  // After the four FMTs, whatever became of them.
  expect(last.offset).toBe(4 * DF_FMT_LENGTH)
})

it('never takes an FMT for type 128', () => {
  // Type 128 with length 89 and a format that adds up to 86 bytes: the layout of FMT stays as it is.
  const e = new DfEncoder()
  // The FMT of FMT that every log begins with is not a problem; another one is.
  e.raw(fmtBytes(128, 89, 'FMT', ['BBnNZ', 'Type,Length,Name,Format,Labels']))
  e.raw(fmtBytes(128, 89, 'FMT', ['QQQQQQQQQQc', 'A,B,C,D,E,F,G,H,I,J,K']))
  expect(e.define(130, 'AAA', 'QB', 'TimeUS,V')).toBe(true)
  const d = new DfDecoder()
  d.push(e.bytes())
  const names = drain(d).map(m => `${m.format.name} `).join('')
  expect(d.problems.badFormats).toBe(1)
  expect(d.formats[DF_FMT_TYPE]!.format).toBe('BBnNZ')
  expect(d.formats[130]!.name).toBe('AAA')
  expect(names).toBe('FMT FMT ')
})

it('counts a truncated end', () => {
  const e = allFieldsEncoder()
  sample(e, 1)
  const log = e.bytes()
  const cut = log.slice(0, log.length - 10)
  const d = new DfDecoder()
  d.push(cut)
  const n = drain(d).length
  d.finish()
  // The two FMTs and the first message (121 bytes); the second is cut.
  expect(n).toBe(3)
  expect(d.problems.truncated).toBe(true)
  expect(d.problems.skipped).toBe(cut.length - (2 * DF_FMT_LENGTH + 121))
})

/**
 * A repeatable stream of bytes (Pikoc's 64-bit product, of which only the low 31 bits count: `Math.imul`).
 *
 * @param n how many
 * @param seed the seed
 * @returns the bytes
 */
function noise(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n)
  let x = seed
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1_103_515_245) + 12_345) & 0x7F_FF_FF_FF
    out[i] = (x >> 16) & 0xFF
  }

  return out
}

/**
 * Noise dressed as messages (the heads everywhere).
 *
 * @returns the bytes
 */
function heads(): Uint8Array {
  const b = noise(200_000, 9)
  for (let i = 0; i + 2 < b.length; i += 3) {
    b[i] = 0xA3
    b[i + 1] = 0x95
    b[i + 2] = Math.min(b[i + 2]!, 128)
  }

  return b
}

it('survives noise and heads everywhere, with every byte accounted for', () => {
  for (const log of [noise(200_000, 7), heads()]) {
    const d = new DfDecoder()
    let taken = 0
    for (let at = 0; at < log.length; at += 4096) {
      d.push(log.slice(at, at + 4096))
      taken += drain(d).reduce((sum, m) => sum + m.format.length, 0)
      expect(d.held() < 4096 + 255).toBe(true)
    }
    d.finish()
    // Work stayed linear and nothing was lost track of: every byte was in a message, or skipped.
    expect(taken + d.problems.skipped).toBe(log.length)
    expect(d.problems.notes.length <= PROBLEMS_KEPT).toBe(true)
  }
})

it('counts messages', () => {
  const e = allFieldsEncoder()
  for (let i = 0; i < 100; i++) {
    sample(e, i * 10)
  }
  const d = new DfDecoder()
  d.push(e.bytes())
  drain(d)
  expect(d.messages).toBe(202)
})

/**
 * A stream that gives `log` in chunks of `chunk` bytes, then ends.
 *
 * @param log the bytes
 * @param chunk the chunk size
 * @returns the reading end
 */
async function streamOf(log: Uint8Array, chunk: number): Promise<MemoryStream> {
  const [a, b] = MemoryStream.pair()
  for (let at = 0; at < log.length; at += chunk) {
    // eslint-disable-next-line no-await-in-loop -- one write after the other
    await a.write(log.slice(at, at + chunk))
  }
  a.close()

  return b
}

it('indexes a stream, keeping at most the offsets it may', async () => {
  const e = allFieldsEncoder()
  for (let i = 0; i < 100; i++) {
    sample(e, i * 10)
  }
  const log = e.bytes()
  const all = await indexLog(await streamOf(log, 1000))
  expect(all.count(129)).toBe(100)
  expect(all.count(128)).toBe(2)
  expect(all.offsetsOf(129).length).toBe(100)
  expect(all.offsetsOf(129)[0]).toBe(2 * DF_FMT_LENGTH)
  expect(all.truncated).toBe(false)
  // With room for 10 offsets: all of them are counted, ten are kept.
  const few = await indexLog(await streamOf(log, log.length), 10)
  expect(few.count(129)).toBe(100)
  expect(few.kept).toBe(10)
  expect(few.truncated).toBe(true)
})

it('reads from a stream', async () => {
  const e = allFieldsEncoder()
  sample(e, 5)
  sample(e, 6)
  const reader = new DataFlashReader(await streamOf(e.bytes(), 1_000_000))
  const times: number[] = []
  // eslint-disable-next-line no-await-in-loop -- one message after the other
  for (let m = await reader.next(); m !== null; m = await reader.next()) {
    times.push(m.timeUs())
  }
  expect(times.join(',')).toBe('-1,-1,5,5,6,6')
})

it('has an encoder that refuses what the reader could not read', () => {
  const e = new DfEncoder()
  expect(e.define(128, 'FMT', 'B', 'A')).toBe(false)
  expect(e.define(0, 'ZERO', 'B', 'A')).toBe(false)
  expect(e.define(130, 'TOOLONG', 'B', 'A')).toBe(false)
  expect(e.define(130, 'BIG', 'ZZZZZ', 'A')).toBe(false)
  expect(e.add(140, [], [])).toBe(false)
})
