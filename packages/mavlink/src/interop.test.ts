// Interop with node-mavlink 2.3.0 and mavlink-mappings 1.0.22-20260311, live: every message of the generated dialects
// (296), with seeded random field values, goes through node-mavlink (v2, signed v2 and, for ids up to 255, v1 frames);
// our message with the same values must make the same bytes, and must decode node-mavlink's v2 frame back to the same
// values. This is pikoc-mavlink's oracle/interop.mjs run as a test instead of generating one: the same PRNG and seed, so
// the same values, message by message.
//
// The one expected difference (pikoc-mavlink's docs/design.md §3.4): node-mavlink's MAVLink 1 frames carry the extension
// fields, ours carry the base payload only; for those messages our frame is node-mavlink's without the extensions, with
// its own length and CRC. Field names differ by a leading underscore: node-mavlink's `_param1` is our `param1`.
import { expect, it } from 'vitest'
import * as mappings from 'mavlink-mappings'
import * as node from 'node-mavlink'
import { toHex } from './bytes'
import type { MessageInfo } from './data'
import { MavLinkPacketParser, MavLinkPacketSignature, MavLinkProtocolV1, MavLinkProtocolV2 } from './protocol'
import { REGISTRY as MINIMAL } from './dialects/minimal'
import { REGISTRY as STANDARD } from './dialects/standard'
import { REGISTRY as COMMON } from './dialects/common'
import { REGISTRY as ARDUPILOTMEGA } from './dialects/ardupilotmega'

/** Our dialects, by mavlink-mappings' module name, in the oracle's order. */
const MODULES = new Map([['minimal', MINIMAL], ['standard', STANDARD], ['common', COMMON], ['ardupilotmega', ARDUPILOTMEGA]])
/** The passphrase the vectors are signed with (from before pikoc-mavlink's rename to pikoc; it's data). */
const KEY_PASSPHRASE = 'pico-mavlink'
const KEY = MavLinkPacketSignature.key(KEY_PASSPHRASE)
const NODE_KEY = node.MavLinkPacketSignature.key(KEY_PASSPHRASE)
const TIMESTAMP = 1_700_000_000_000
const LINK_ID = 7

/** The PRNG's state: mulberry32, seeded as the oracle seeds it. */
const prng = { seed: 0x5E_ED }

/**
 * The next number of a small deterministic PRNG (mulberry32), so the values are the oracle's every time.
 *
 * @returns 0 to 1 (excluded)
 */
function rand(): number {
  prng.seed = (prng.seed + 0x6D_2B_79_F5) | 0
  let t = Math.imul(prng.seed ^ (prng.seed >>> 15), 1 | prng.seed)
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)

  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

/**
 * A whole number.
 *
 * @param lo the least
 * @param hi the most
 * @returns lo to hi
 */
function int(lo: number, hi: number): number {
  return lo + Math.floor(rand() * (hi - lo + 1))
}

/** The ranges of the integer wire types. */
const RANGES: Record<string, [number, number]> = {
  char: [0, 127], int8_t: [-128, 127], uint8_t: [0, 255], uint8_t_mavlink_version: [0, 255],
  int16_t: [-32_768, 32_767], uint16_t: [0, 65_535], int32_t: [-2_147_483_648, 2_147_483_647], uint32_t: [0, 4_294_967_295],
}

/** How a value of each non-integer wire type is made. */
const MAKERS: Record<string, () => number | bigint> = {
  int64_t: () => BigInt(int(-(2 ** 31), 2 ** 31)) * BigInt(int(1, 2 ** 20)),
  uint64_t: () => BigInt(int(0, 2 ** 31)) * BigInt(int(1, 2 ** 20)),
  float: () => Math.fround(int(-1_000_000, 1_000_000) / 1000),
  double: () => int(-1_000_000_000, 1_000_000_000) / 10_000,
}

const TEXT = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_'

/**
 * A value of a wire type.
 *
 * @param type the type (`uint16_t`, …)
 * @returns the value
 */
function value(type: string): number | bigint {
  const make = MAKERS[type]

  return make === undefined ? int(...RANGES[type]!) : make()
}

/**
 * A text of up to `length` characters.
 *
 * @param length the most
 * @returns the text
 */
function text(length: number): string {
  const n = int(0, length)
  let s = ''
  for (let i = 0; i < n; i++) {
    s += TEXT[int(0, TEXT.length - 1)]
  }

  return s
}

/**
 * A value for a field.
 *
 * @param f the field
 * @returns the value
 */
function fieldValue(f: mappings.MavLinkPacketField): unknown {
  const item = f.type.replace('[]', '')
  if (f.type === 'char[]') {
    return text(f.length)
  }

  return f.length ? Array.from({ length: f.length }, () => value(item)) : value(item)
}

/** One message: what node-mavlink made of it. */
interface Case {
  /** The test's name. */
  name: string
  /** Our message class. */
  info: MessageInfo
  /** The field values, by our names. */
  values: [string, unknown][]
  /** The sequence number. */
  seq: number
  /** The sender's system id. */
  sysid: number
  /** The sender's component id. */
  compid: number
  /** node-mavlink's MAVLink 2 frame. */
  v2: Uint8Array
  /** node-mavlink's signed MAVLink 2 frame. */
  signed: Uint8Array
  /** The MAVLink 1 frame we must make (null for an id above 255, which MAVLink 1 cannot carry). */
  v1: Uint8Array | null
}

type NodeClass = mappings.MavLinkDataConstructor<mappings.MavLinkData>

/**
 * node-mavlink's MAVLink 1 frame cut to the base payload (the frame we send), its length and CRC redone.
 *
 * @param clazz the message class
 * @param v1 node-mavlink's frame
 * @returns our frame
 */
function withoutExtensions(clazz: NodeClass, v1: Uint8Array): Uint8Array {
  if (!clazz.FIELDS.some(f => f.extension)) {
    return v1
  }
  const base = clazz.FIELDS.filter(f => !f.extension).reduce((a, f) => a + (f.length || 1) * f.size, 0)
  const frame = Buffer.alloc(6 + base + 2)
  frame.set(v1.subarray(0, 6 + base))
  frame[1] = base
  frame.writeUInt16LE(mappings.x25crc(frame, 1, 2, clazz.MAGIC_NUMBER), 6 + base)

  return frame
}

/**
 * node-mavlink's frames of a message with random values (the PRNG is used as the oracle uses it).
 *
 * @param module the dialect's module
 * @param id the message id
 * @param clazz node-mavlink's class
 * @param info our class
 * @returns the case
 */
function makeCase(module: string, id: number, clazz: NodeClass, info: MessageInfo): Case {
  const Message = clazz
  const msg = new Message() as unknown as Record<string, unknown>
  const values: [string, unknown][] = []
  for (const f of clazz.FIELDS) {
    const v = fieldValue(f)
    msg[f.name] = v
    values.push([f.name.replace(/^_/u, ''), v])
  }
  const seq = int(0, 255)
  const v2 = new node.MavLinkProtocolV2(int(1, 255), int(1, 255)).serialize(msg as unknown as mappings.MavLinkData, seq)
  const [sysid, compid] = [v2[5]!, v2[6]!]
  const signer = new node.MavLinkProtocolV2(sysid, compid, node.MavLinkProtocolV2.IFLAG_SIGNED)
  const signed = signer.sign(signer.serialize(msg as unknown as mappings.MavLinkData, seq), LINK_ID, NODE_KEY, TIMESTAMP)
  const v1 = id <= 255 ? new node.MavLinkProtocolV1(sysid, compid).serialize(msg as unknown as mappings.MavLinkData, seq) : null
  const name = `${clazz.MSG_NAME} (${module}, id ${id})`

  return { name, info, values, seq, sysid, compid, v2, signed, v1: v1 === null ? null : withoutExtensions(clazz, v1) }
}

/**
 * Every message of a dialect, in the oracle's order.
 *
 * @param module the dialect's module
 * @param ours our registry of it
 * @returns the cases
 */
function moduleCases(module: string, ours: Map<number, MessageInfo>): Case[] {
  const registry = (mappings as unknown as Record<string, { REGISTRY: mappings.MavLinkPacketRegistry }>)[module]!.REGISTRY

  return Object.entries(registry).map(([id, clazz]) => {
    const info = ours.get(Number(id))
    if (info === undefined) {
      throw new Error(`${module}: no class for ${id}`)
    }

    return makeCase(module, Number(id), clazz, info)
  })
}

/**
 * Every message of every dialect, in the oracle's order.
 *
 * @returns the cases
 */
function makeCases(): Case[] {
  return [...MODULES].flatMap(([module, ours]) => moduleCases(module, ours))
}

const CASES = makeCases()

it('covers every message of the four dialects, with the oracle\'s values', () => {
  expect(CASES.length).toBe(296)
  // The first and the last case's frames as pikoc-mavlink's generated interop.test.pi has them: the same PRNG, the
  // same values.
  expect(toHex(CASES[0]!.v2)).toBe('fd090000504f8f000000daa8c4b549f31a60a776b0')
  expect(toHex(CASES[295]!.v2))
    .toBe('fd1b0000da1b41342b00eae060f55033474d397a544c7457526b4b414b6a4a4c4f63356864158c')
})

for (const [i, c] of CASES.entries()) {
  it(`case ${i}: ${c.name}`, () => {
    const m = c.info.decode(new Uint8Array(0))
    Object.assign(m, Object.fromEntries(c.values))
    expect(toHex(new MavLinkProtocolV2(c.sysid, c.compid).serialize(m, c.seq))).toBe(toHex(c.v2))
    const signer = new MavLinkProtocolV2(c.sysid, c.compid, MavLinkProtocolV2.IFLAG_SIGNED)
    expect(toHex(signer.sign(signer.serialize(m, c.seq), LINK_ID, KEY, TIMESTAMP))).toBe(toHex(c.signed))

    if (c.v1 !== null) {
      // v1: node-mavlink's frame without the extension fields, for a message that has some
      expect(toHex(new MavLinkProtocolV1(c.sysid, c.compid).serialize(m, c.seq))).toBe(toHex(c.v1))
    }
    const d = c.info.decode(new MavLinkPacketParser().parse(new Uint8Array(c.v2)).payload) as unknown as Record<string, unknown>
    for (const [field, v] of c.values) {
      expect(d[field], field).toEqual(v)
    }
  })
}
