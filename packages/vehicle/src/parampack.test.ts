import { MavParamType } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import {
  PARAM_PACK_MAGIC, PARAM_PACK_MAGIC_WITH_DEFAULTS, type PackedParam, ParamPackError, decodeParamPack, encodeParamPack,
} from './parampack'
import { TypedParamValue, showParam } from './params'

/**
 * A parameter.
 *
 * @param name its name
 * @param value its value
 * @returns the parameter
 */
function param(name: string, value: TypedParamValue): PackedParam {
  return { name, value }
}

/**
 * An INT8 parameter.
 *
 * @param name its name
 * @param v its value
 * @returns the parameter
 */
function int8(name: string, v: number): PackedParam {
  return param(name, TypedParamValue.int(v, MavParamType.INT8))
}

/**
 * An INT16 parameter.
 *
 * @param name its name
 * @param v its value
 * @returns the parameter
 */
function int16(name: string, v: number): PackedParam {
  return param(name, TypedParamValue.int(v, MavParamType.INT16))
}

/**
 * An INT32 parameter.
 *
 * @param name its name
 * @param v its value
 * @returns the parameter
 */
function int32(name: string, v: number): PackedParam {
  return param(name, TypedParamValue.int(v, MavParamType.INT32))
}

/**
 * A REAL32 parameter.
 *
 * @param name its name
 * @param v its value
 * @returns the parameter
 */
function float(name: string, v: number): PackedParam {
  return param(name, TypedParamValue.real(v, MavParamType.REAL32))
}

/**
 * What a parameter shows as: name, type and value.
 *
 * @param p the parameter
 * @returns the text
 */
function shown(p: PackedParam): string {
  return `${p.name}:${showParam(p.value)}:${p.value.type}`
}

/**
 * Whether two lists show the same.
 *
 * @param a one list
 * @param b the other
 * @returns true when they do
 */
function sameAll(a: PackedParam[], b: PackedParam[]): boolean {
  return a.length === b.length && a.every((p, i) => shown(p) === shown(b[i]!))
}

/**
 * The code of the error `work` throws, or `ok`.
 *
 * @param work the work
 * @returns the code
 */
function codeFrom(work: () => unknown): string {
  try {
    work()

    return 'ok'
  } catch (error) {
    if (error instanceof ParamPackError) {
      return error.code
    }
    throw error
  }
}

/**
 * The code of the error decoding `b` gives, or "ok".
 *
 * @param b the file
 * @returns the code
 */
function codeOf(b: Uint8Array): string {
  return codeFrom(() => decodeParamPack(b))
}

/**
 * The code of the error encoding gives, or "ok".
 *
 * @param params the parameters
 * @param withDefaults whether with defaults
 * @returns the code
 */
function encodeCode(params: PackedParam[], withDefaults: boolean): string {
  return codeFrom(() => encodeParamPack(params, params.length, withDefaults))
}

/**
 * Bytes of a list.
 *
 * @param list the bytes
 * @returns them
 */
function bytesOf(list: number[]): Uint8Array {
  return Uint8Array.from(list)
}

/** A small pseudo-random sequence, the same on every run. */
class Lcg {
  private state = 12345

  /**
   * The next number.
   *
   * @param n the bound
   * @returns 0 to n - 1
   */
  next(n: number): number {
    // The low 31 bits of state * 1103515245 + 12345, as 64-bit integers have them.
    this.state = (Math.imul(this.state, 1103515245) + 12345) & 0x7FFFFFFF

    return (this.state >> 8) % n
  }
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_'

/**
 * A name of a group.
 *
 * @param rng the numbers
 * @param prefix the group's prefix
 * @returns the name
 */
function nameIn(rng: Lcg, prefix: number): string {
  let name = `P${prefix}_`
  const extra = rng.next(12) + 1
  for (let i = 0; i < extra && name.length < 16; i++) {
    name += LETTERS[rng.next(LETTERS.length)]
  }

  return name
}

/**
 * `count` names in the order the vehicle lists them: groups of a shared prefix, as ArduPilot's are ("ATC_RAT_RLL_P").
 *
 * @param count how many
 * @returns the names
 */
function names(count: number): string[] {
  const rng = new Lcg()
  const out = new Set<string>()
  while (out.size < count) {
    const prefix = rng.next(40) + 1
    const group = rng.next(6) + 1
    for (let g = 0; g < group && out.size < count; g++) {
      out.add(nameIn(rng, prefix))
    }
  }

  return [...out]
}

/**
 * A parameter of a random type.
 *
 * @param rng the numbers
 * @param name its name
 * @returns the parameter
 */
function randomParam(rng: Lcg, name: string): PackedParam {
  const makers = [
    (): PackedParam => int8(name, rng.next(256) - 128),
    (): PackedParam => int16(name, rng.next(65536) - 32768),
    (): PackedParam => int32(name, rng.next(65536) * 65536 - 2147483648 + rng.next(65536)),
    (): PackedParam => float(name, (rng.next(2000000) - 1000000) / 64),
  ]

  return makers[rng.next(4)]!()
}

/**
 * `count` generated parameters.
 *
 * @param count how many
 * @returns the parameters
 */
function generated(count: number): PackedParam[] {
  const rng = new Lcg()

  return names(count).map(name => randomParam(rng, name))
}

it('round-trips thousands of generated names, in all four types', () => {
  const params = generated(3000)
  const file = encodeParamPack(params, 3000)
  const pack = decodeParamPack(file)
  expect(pack.total).toBe(3000)
  expect(pack.withDefaults).toBe(false)
  expect(pack.params.length).toBe(3000)
  expect(sameAll(pack.params, params)).toBe(true)
})

it('stores the part of a name it shares with the one before once', () => {
  // The second name rests on the first: its entry holds 1 + 1 + (name without the shared part) + value bytes.
  const short = encodeParamPack([int8('ATC_RAT_RLL_P', 1), int8('ATC_RAT_RLL_I', 2)], 2)
  const alone = encodeParamPack([int8('ATC_RAT_RLL_P', 1), int8('XTC_RAT_RLL_I', 2)], 2)
  expect(alone.length - short.length).toBe(12)
  expect(decodeParamPack(short).params[1]!.name).toBe('ATC_RAT_RLL_I')
})

it('holds names of every length from 1 to 16 characters', () => {
  const params: PackedParam[] = []
  let name = ''
  for (let n = 1; n <= 16; n++) {
    name = `${LETTERS[n]}${name}`
    params.push(int8(name, n))
  }
  const pack = decodeParamPack(encodeParamPack(params, 16))
  expect(sameAll(pack.params, params)).toBe(true)
  // A name of one character, and one of the full sixteen, are both fine; a name that rests wholly on the one before is
  // not made.
  expect(pack.params[0]!.name.length).toBe(1)
  expect(pack.params[15]!.name.length).toBe(16)
})

it('reads the length byte as the bytes that follow the shared ones, minus one', () => {
  // By hand, as a vehicle lays it out: the high nibble of byte 1 is how many bytes of the name follow the shared ones,
  // minus one. "PILOT_THR_FILT" (14 bytes, nothing shared: 14 - 1 = 13 in the nibble), then "PILOT_THR_BHV" sharing
  // "PILOT_THR_" (10) and adding "BHV" (3 - 1 = 2), then "PILOT_THR_BHV2" sharing all 13 of those and adding "2" (1 - 1 =
  // 0).
  const bytes = [0x1b, 0x67, 3, 0, 3, 0, 4, 0xD0, ...new TextEncoder().encode('PILOT_THR_FILT')]
  bytes.push(0, 0, 0, 0)
  bytes.push(2, 0x2A, 66, 72, 86, 5, 0)
  bytes.push(2, 0x0D, 50, 6, 0)
  const pack = decodeParamPack(bytesOf(bytes))
  expect(pack.params.map(p => p.name).join(',')).toBe('PILOT_THR_FILT,PILOT_THR_BHV,PILOT_THR_BHV2')
  expect(pack.params.map(p => showParam(p.value)).join(',')).toBe('0,5,6')
  // A name that would be over 16 bytes with the shared ones is refused.
  const long = [0x1b, 0x67, 2, 0, 2, 0, 2, 0xF0, ...Array.from({ length: 16 }, () => 65), 0, 0, 2, 0x1F, 66, 67, 0, 0]
  expect(codeOf(bytesOf(long))).toBe('BAD_ENTRY')
})

it('holds a name that is the start of the one before it', () => {
  const params = [int8('ABCDEFGH', 1), int8('ABCD', 2), int8('AB', 3), int8('A', 4)]
  expect(sameAll(decodeParamPack(encodeParamPack(params, 4)).params, params)).toBe(true)
})

it('carries every type at its extremes, an INT32 with all its bits', () => {
  const params = [
    int8('A_MIN', -128),
    int8('A_MAX', 127),
    int16('B_MIN', -32768),
    int16('B_MAX', 32767),
    int32('C_MIN', -2147483648),
    int32('C_MAX', 2147483647),
    int32('C_BIG', 16777217),
    float('D_ZERO', 0),
    float('D_NEG', -1.5),
    float('D_SMALL', 1.0e-30),
  ]
  const pack = decodeParamPack(encodeParamPack(params, 10))
  expect(sameAll(pack.params, params)).toBe(true)
  // An INT32 keeps all its bits, which a float field could not.
  expect(showParam(pack.params[6]!.value)).toBe('16777217')
})

/**
 * Where the value of the entry at `at` (after its padding) is.
 *
 * @param b the file
 * @param at where the padding before the entry starts
 * @returns where the value starts, and its size
 */
function valueOfEntry(b: Uint8Array, at: number): { from: number, size: number } {
  let i = at
  while (b[i] === 0) {
    i += 1
  }

  return { from: i + 2 + (b[i + 1]! >> 4) + 1, size: [0, 1, 2][b[i]! & 0xF] ?? 4 }
}

/**
 * Whether any value in the file (found by walking the entries again, here by the layout) crosses a multiple of
 * `readSize`.
 *
 * @param b the file
 * @param readSize the read size
 * @returns true when one does
 */
function valuesCross(b: Uint8Array, readSize: number): boolean {
  const walk = { at: 6, crossed: false }
  const count = b[2]! | (b[3]! << 8)
  for (let seen = 0; seen < count; seen++) {
    const { from, size } = valueOfEntry(b, walk.at)
    walk.crossed ||= size > 1 && Math.floor(from / readSize) !== Math.floor((from + size - 1) / readSize)
    walk.at = from + size
  }

  return walk.crossed
}

it('pads so that no value crosses a read packet, for several read sizes, and decodes through the padding', () => {
  // Whatever the read size, no multi-byte value crosses the edge of a read packet, and the decoder skips the padding.
  for (const readSize of [8, 9, 16, 31, 64, 239]) {
    const params = generated(400)
    const file = encodeParamPack(params, 400, false, readSize)
    expect(sameAll(decodeParamPack(file).params, params)).toBe(true)
    // Every value of the file starts and ends inside one read packet: walk the file as the decoder does.
    expect(valuesCross(file, readSize)).toBe(false)
  }
})

it('carries a firmware default where there is one', () => {
  const a: PackedParam = {
    name: 'A_ONE',
    value: TypedParamValue.int(5, MavParamType.INT16),
    firmwareDefault: TypedParamValue.int(-3, MavParamType.INT16),
  }
  const b = float('A_TWO', 2.5)
  const c: PackedParam = {
    name: 'B_THREE',
    value: TypedParamValue.real(1.5, MavParamType.REAL32),
    firmwareDefault: TypedParamValue.real(0.25, MavParamType.REAL32),
  }
  const pack = decodeParamPack(encodeParamPack([a, b, c], 3, true))
  expect(pack.withDefaults).toBe(true)
  expect(showParam(pack.params[0]!.firmwareDefault!)).toBe('-3')
  expect(pack.params[1]!.firmwareDefault === undefined).toBe(true)
  expect(showParam(pack.params[2]!.firmwareDefault!)).toBe('0.25')
  expect(sameAll(pack.params, [a, b, c])).toBe(true)
})

it('says how many parameters the vehicle has, also for a slice', () => {
  // A slice of a vehicle that has 1370 parameters: the header says how many are in the file and how many there are.
  const pack = decodeParamPack(encodeParamPack([int8('A_ONE', 1), int8('A_TWO', 2)], 1370))
  expect(pack.total).toBe(1370)
  expect(pack.params.length).toBe(2)
})

it('holds no parameters', () => {
  expect(decodeParamPack(encodeParamPack([], 0)).params.length).toBe(0)
})

it('has the right magic in its header', () => {
  const plain = encodeParamPack([int8('A', 1)], 1)
  const defaults = encodeParamPack([int8('A', 1)], 1, true)
  expect(plain[0]! | (plain[1]! << 8)).toBe(PARAM_PACK_MAGIC)
  expect(defaults[0]! | (defaults[1]! << 8)).toBe(PARAM_PACK_MAGIC_WITH_DEFAULTS)
})

it('ignores padding after the last entry', () => {
  const good = encodeParamPack([int8('A_ONE', 1)], 1)
  const longer = new Uint8Array(good.length + 5)
  longer.set(good, 0)
  expect(codeOf(longer)).toBe('ok')
})

it('holds only printable ASCII in a name, reading and writing', () => {
  // A space, a control byte and a byte above 0x7E in a name are refused, and so is a name written with them.
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x01, 0x00, 0x20, 0x01]))).toBe('BAD_ENTRY')
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x01, 0x00, 0x07, 0x01]))).toBe('BAD_ENTRY')
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x01, 0x00, 0xE9, 0x01]))).toBe('BAD_ENTRY')
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x01, 0x00, 0x7E, 0x01]))).toBe('ok')
  expect(encodeCode([int8('A B', 1)], false)).toBe('BAD_NAME')
  expect(encodeCode([int8('Ä', 1)], false)).toBe('BAD_NAME')
})

it('takes a default only under the magic of a file with defaults', () => {
  // Flags 1 under the magic of a file without defaults: refused (a vehicle only sets it when asked for defaults).
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x11, 0x00, 0x41, 0x01, 0x02]))).toBe('BAD_ENTRY')
  expect(codeOf(bytesOf([0x1c, 0x67, 1, 0, 1, 0, 0x11, 0x00, 0x41, 0x01, 0x02]))).toBe('ok')
})

it('refuses a read size under 8 (which would never end, or divide by zero)', () => {
  for (const size of [0, 1, 3, -5, 7]) {
    expect(codeFrom(() => encodeParamPack([int32('A', 1)], 1, false, size))).toBe('BAD_READ_SIZE')
  }
  expect(codeFrom(() => encodeParamPack([int32('A', 1)], 1, false, 8))).toBe('ok')
})

/**
 * What decoding `b` comes to: "pack" or the code of the error. Anything else would fail the test.
 *
 * @param b the file
 * @returns the outcome
 */
function outcomeOf(b: Uint8Array): string {
  const code = codeOf(b)

  return code === 'ok' ? 'pack' : code
}

const CODES = ['pack', 'BAD_MAGIC', 'TRUNCATED', 'BAD_ENTRY', 'COUNT_MISMATCH', 'TOO_MANY_ENTRIES']

/**
 * Random bytes, most of them under a valid magic.
 *
 * @param rng the numbers
 * @returns the bytes
 */
function randomFile(rng: Lcg): Uint8Array {
  const length = rng.next(300)
  const b = Uint8Array.from({ length }, () => rng.next(256))
  if (length >= 6 && rng.next(4) !== 0) {
    b[0] = rng.next(2) === 0 ? 0x1b : 0x1c
    b[1] = 0x67
  }

  return b
}

it('comes to a pack or a known error for random bytes under a valid magic', () => {
  const rng = new Lcg()
  // Random bytes under a valid magic, of every length from 0 to a few hundred.
  for (let round = 0; round < 3000; round++) {
    expect(CODES.includes(outcomeOf(randomFile(rng)))).toBe(true)
  }
})

/**
 * A damaged copy of a file: flipped bytes (kind 0), cut (kind 1) or extended (kind 2).
 *
 * @param rng the numbers
 * @param original the file
 * @returns the copy
 */
function damaged(rng: Lcg, original: Uint8Array): Uint8Array {
  const kind = rng.next(3)
  const length = kind === 1 ? rng.next(original.length + 1) : original.length + rng.next(40)
  const copy = Uint8Array.from({ length }, (_, i) => (i < original.length ? original[i]! : rng.next(256)))
  if (kind === 0) {
    // Flipped bytes.
    for (let k = 0; k < 1 + rng.next(4); k++) {
      copy[rng.next(copy.length)] = rng.next(256)
    }
  }

  return copy
}

it('comes to a pack or a known error for valid files that are flipped, cut or extended', () => {
  const rng = new Lcg()
  const good = encodeParamPack(generated(120), 120)
  const goodWithDefaults = encodeParamPack(generated(60), 60, true)
  for (const original of [good, goodWithDefaults]) {
    for (let round = 0; round < 1500; round++) {
      expect(CODES.includes(outcomeOf(damaged(rng, original)))).toBe(true)
    }
  }
  // The undamaged files still decode.
  expect(decodeParamPack(good).params.length).toBe(120)
})

it('refuses a bad magic, a bad type or flags, a cut-off entry and a count that does not match', () => {
  const good = encodeParamPack([int8('A_ONE', 1), int16('A_TWO', 2)], 2)
  // A short header, a wrong magic.
  expect(codeOf(bytesOf([0x1b, 0x67, 0]))).toBe('TRUNCATED')
  expect(codeOf(bytesOf([0x00, 0x00, 0, 0, 0, 0]))).toBe('BAD_MAGIC')
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0]))).toBe('COUNT_MISMATCH')
  // A type that is not one of the four, and flags that are not 0 or 1.
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x05, 0x00, 0x41, 0x00]))).toBe('BAD_ENTRY')
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x21, 0x00, 0x41, 0x00]))).toBe('BAD_ENTRY')
  // An entry cut off inside its value, and inside its first two bytes.
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x03, 0x00, 0x41, 0x00]))).toBe('TRUNCATED')
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x01]))).toBe('TRUNCATED')
  // Sharing more of the previous name than there is.
  expect(codeOf(bytesOf([0x1b, 0x67, 1, 0, 1, 0, 0x01, 0x31, 0x41, 0x00]))).toBe('BAD_ENTRY')
  // A file that ends before the entries the header counts, and one with entries the header does not.
  expect(codeOf(good.slice(0, good.length - 2))).toBe('TRUNCATED')
  expect(codeOf(bytesOf([0x1b, 0x67, 2, 0, 2, 0, 0x01, 0x00, 0x41, 0x01]))).toBe('COUNT_MISMATCH')
  expect(codeOf(bytesOf([0x1b, 0x67, 0, 0, 1, 0, 0x01, 0x00, 0x41, 0x01]))).toBe('TOO_MANY_ENTRIES')
  expect(codeOf(good)).toBe('ok')
})

it('refuses to write a name or a type the file cannot hold', () => {
  expect(encodeCode([int8('', 1)], false)).toBe('BAD_NAME')
  expect(encodeCode([int8('ABCDEFGHIJKLMNOPQ', 1)], false)).toBe('BAD_NAME')
  expect(encodeCode([param('A', TypedParamValue.int(1, MavParamType.INT64))], false)).toBe('UNSUPPORTED_TYPE')
  expect(encodeCode([param('A', TypedParamValue.int(1, MavParamType.UINT8))], false)).toBe('UNSUPPORTED_TYPE')
  expect(encodeCode([param('A', TypedParamValue.real(1, MavParamType.REAL64))], false)).toBe('UNSUPPORTED_TYPE')
  const withDefault: PackedParam = {
    name: 'A',
    value: TypedParamValue.int(1, MavParamType.INT8),
    firmwareDefault: TypedParamValue.int(2, MavParamType.INT8),
  }
  expect(encodeCode([withDefault], false)).toBe('UNSUPPORTED_TYPE')
  expect(encodeCode([withDefault], true)).toBe('ok')
})
