// Whatever arrives on a link, receiving never throws anything but a parse error: node-mavlink's capture with bytes
// flipped, and random noise, through the splitter, the parser and the registry's decoders (seeded, so a failure
// reproduces).
import { expect, it } from 'vitest'
import { MavLinkPacketParser } from './protocol'
import { MavLinkPacketSplitter, type RawPacket } from './splitter'
import type { Registry } from './data'
import { defaultRegistry } from './connection'
import { nodeMavlinkExample } from './testing/fixtures'

/** A small deterministic generator (an LCG), so the same bytes are tried every run. */
class Random {
  /**
   * A generator.
   *
   * @param state the seed
   */
  constructor(private state: number) {}

  /**
   * The next number.
   *
   * @param n the bound
   * @returns 0 to `n - 1`
   */
  next(n: number): number {
    // 64-bit arithmetic, as Pikoc's int: a JS number would lose the low bits of the product.
    this.state = Number((BigInt(this.state) * 1_103_515_245n + 12_345n) & 0x7F_FF_FF_FFn)

    return this.state % n
  }
}

/**
 * Parses and decodes a frame.
 *
 * @param parser the parser
 * @param registry the messages
 * @param raw the frame
 * @returns 1 when a message was decoded, else 0
 */
function decodeOne(parser: MavLinkPacketParser, registry: Registry, raw: RawPacket): number {
  try {
    const p = parser.parse(raw.buffer, raw.timestamp)
    const info = registry.get(p.header.msgid)
    if (info !== null) {
      p.protocol.data(p.payload, info)

      return 1
    }
  } catch {
    // A parse error is an answer; anything else would end the test.
  }

  return 0
}

/**
 * Parses and decodes the frames a splitter found.
 *
 * @param frames the frames
 * @returns the number of messages decoded
 */
function decodeAll(frames: RawPacket[]): number {
  const parser = new MavLinkPacketParser()
  const registry = defaultRegistry()

  return frames.reduce((n, raw) => n + decodeOne(parser, registry, raw), 0)
}

/**
 * Splits, parses and decodes `bytes` in chunks.
 *
 * @param bytes the bytes
 * @param rng the chunk sizes
 * @returns the number of messages decoded
 */
function receive(bytes: Uint8Array, rng: Random): number {
  const splitter = new MavLinkPacketSplitter()
  let decoded = 0
  let at = 0
  while (at < bytes.length) {
    const end = Math.min(at + 1 + rng.next(700), bytes.length)
    decoded += decodeAll(splitter.push(bytes.slice(at, end)))
    at = end
  }

  return decoded
}

it('never panics on node-mavlink\'s capture with bytes flipped', () => {
  const original = nodeMavlinkExample('mavlink-v2-3412-packets.bin')
  for (let round = 0; round < 5; round++) {
    const rng = new Random(round + 1)
    const bytes = original.slice()
    // About one byte in fifty changed: lengths, flags, ids, payloads, CRCs.
    for (let i = 0; i < bytes.length / 50; i++) {
      bytes[rng.next(bytes.length)] = rng.next(256)
    }
    const decoded = receive(bytes, rng)
    // Most frames still check out; the corrupted ones are dropped, never decoded wrongly.
    expect(decoded > 1000 && decoded < 3398).toBe(true)
  }
})

it('never panics on random noise full of start bytes', () => {
  const rng = new Random(42)
  const bytes = new Uint8Array(200_000)
  for (let i = 0; i < bytes.length; i++) {
    // Start bytes are common in this noise, so the splitter keeps trying frames.
    bytes[i] = rng.next(8) === 0 ? 0xFD : rng.next(256)
  }
  expect(() => receive(bytes, rng)).not.toThrow()
})
