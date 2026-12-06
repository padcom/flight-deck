import { expect, it } from 'vitest'
import { x25crc } from './crc'
import { MavLinkPacketSplitter, MavLinkTLogPacketSplitter } from './splitter'
import {
  MavLinkError, MavLinkPacketParser, type MavLinkProtocol, MavLinkPacketSignature, MavLinkProtocolV1, MavLinkProtocolV2,
} from './protocol'
import { Heartbeat, MavType } from './dialects/minimal'
import { ParamValue, SetupSigning, SysStatus } from './dialects/common'
import { nodeMavlinkExample } from './testing/fixtures'

/**
 * How a splitter splits node-mavlink's capture in chunks of `chunk` bytes.
 *
 * @param chunk the chunk size
 * @returns frames and counters
 */
function counts(chunk: number): string {
  const bytes = nodeMavlinkExample('mavlink-v2-3412-packets.bin')
  const s = new MavLinkPacketSplitter()
  let n = 0
  for (let i = 0; i < bytes.length; i += chunk) {
    n += s.push(bytes.slice(i, i + chunk)).length
  }

  return `${n} ${s.validPackets}/${s.invalidPackets}/${s.unknownPackets}`
}

/**
 * A ground station's heartbeat.
 *
 * @returns the message
 */
function heartbeat(): Heartbeat {
  const h = new Heartbeat()
  h.type = MavType.GCS
  h.mavlinkVersion = 3

  return h
}

it('computes CRC-16/MCRF4XX', () => {
  const p = new TextEncoder().encode('123456789')
  expect(x25crc(p, 0, p.length)).toBe(0x6F91)
})

it('splits node-mavlink\'s capture as node-mavlink does, in any chunking', () => {
  // node-mavlink 2.3.0 gives the same (pikoc-mavlink's oracle/counts.mjs).
  expect(counts(1 << 30)).toBe('3398 3398/0/14')
  expect(counts(1)).toBe('3398 3398/0/14')
  expect(counts(13)).toBe('3398 3398/0/14')
})

it('serializes and parses MAVLink 1 and 2', () => {
  const parser = new MavLinkPacketParser()
  const protocols: MavLinkProtocol[] = [new MavLinkProtocolV1(42, 7), new MavLinkProtocolV2(42, 7)]
  for (const proto of protocols) {
    const got = new MavLinkPacketSplitter().push(proto.serialize(heartbeat(), 300))
    expect(got.length).toBe(1)
    const p = parser.parse(got[0]!.buffer)
    expect(`${p.protocol.name()} ${p.header.sysid}/${p.header.compid} seq ${p.header.seq} msg ${p.header.msgid}`)
      .toBe(`${proto.name()} 42/7 seq 44 msg 0`)
    const m = p.protocol.data(p.payload, Heartbeat.INFO)
    expect(m).toBeInstanceOf(Heartbeat)
    expect((m as Heartbeat).type).toBe(MavType.GCS)
    expect((m as Heartbeat).mavlinkVersion).toBe(3)
  }
})

it('truncates v2 payloads, not v1, which carries only base fields', () => {
  const s = new SysStatus()
  s.load = 500
  const v1 = new MavLinkProtocolV1().serialize(s, 0)
  const v2 = new MavLinkProtocolV2().serialize(s, 0)
  // v1: the 31 base bytes (no extensions); v2: up to the last non-zero byte.
  expect(v1[1]).toBe(31)
  expect(v2[1]).toBeLessThan(31)
  expect(SysStatus.decode(new MavLinkProtocolV2().payload(v2)).load).toBe(500)
  // All zeros: v2 keeps the first byte.
  expect(new MavLinkProtocolV2().serialize(new ParamValue(), 0)[1]).toBe(1)
})

it('refuses ids above 255 in MAVLink 1', () => {
  let code = 'sent'
  try {
    new MavLinkProtocolV1().serialize(new SetupSigning(), 0)
  } catch (error) {
    ({ code } = error as MavLinkError)
  }
  expect(code).toBe('UNSUPPORTED_BY_V1')
  // MAVLink 2 sends it.
  expect(new MavLinkProtocolV2().serialize(new SetupSigning(), 0)[7]).toBe(0)
})

it('signs and verifies MAVLink 2 frames', () => {
  const key = MavLinkPacketSignature.key('qwerty')
  const proto = new MavLinkProtocolV2(1, 1, MavLinkProtocolV2.IFLAG_SIGNED)
  const signed = proto.sign(proto.serialize(heartbeat(), 0), 5, key, 1_700_000_000_000)
  const got = new MavLinkPacketSplitter().push(signed)
  expect(got.length).toBe(1)
  const sig = new MavLinkPacketParser().parse(got[0]!.buffer).signature!
  expect(sig.linkId).toBe(5)
  expect(sig.timestamp).toBe((1_700_000_000_000 - MavLinkProtocolV2.SIGNATURE_START_TIME) * 100)
  expect(sig.matches(key)).toBe(true)
  expect(sig.matches(MavLinkPacketSignature.key('wrong'))).toBe(false)
})

it('resynchronizes after junk and a bad CRC', () => {
  // sysid 1: the default 254 is 0xFE, a MAVLink 1 start byte, which a resync would rightly try too.
  const good = new MavLinkProtocolV2(1, 1).serialize(heartbeat(), 1)
  const bad = good.slice()
  bad[bad.length - 1]! ^= 0xFF
  // Junk without a start byte, then a frame whose CRC is wrong (drops one byte and resyncs).
  const junk = Uint8Array.of(0, 0, 0x42, 0, 0)
  const s = new MavLinkPacketSplitter()
  expect(s.push(Uint8Array.from([...junk, ...bad, ...good])).length).toBe(1)
  expect(s.validPackets).toBe(1)
  expect(s.invalidPackets).toBe(1)
})

it('keeps its buffer bounded', () => {
  const s = new MavLinkPacketSplitter({ maxBuffer: 1024 })
  // A start byte announcing a long frame, then noise: the buffer stays bounded.
  const noise = new Uint8Array(100_000)
  noise[0] = 0xFD
  noise[1] = 255
  s.push(noise)
  expect(s.buffered).toBeLessThanOrEqual(1024)
})

it('splits node-mavlink\'s GH-5 capture', () => {
  // node-mavlink 2.3.0 with the same dialects gives the same counts.
  const s = new MavLinkPacketSplitter()
  const n = s.push(nodeMavlinkExample('GH-5.bin')).length
  expect(`${n} ${s.validPackets}/${s.invalidPackets}/${s.unknownPackets}`).toBe('137 137/0/1')
})

it('splits node-mavlink\'s vtol tlog in any chunking', () => {
  // node-mavlink finds these frames only when it gets the file in one chunk (it loses frames a chunk boundary cuts).
  const tlog = nodeMavlinkExample('vtol.tlog')
  for (const size of [tlog.length, 65536, 4096, 7, 1]) {
    const t = new MavLinkTLogPacketSplitter()
    const pieces = Array.from({ length: Math.ceil(tlog.length / size) }, (_, i) => tlog.slice(i * size, (i + 1) * size))
    const frames = pieces.flatMap(piece => t.push(piece))
    const first = frames[0]?.timestamp ?? -1
    expect(`${size}: ${frames.length} ${t.validPackets}/${t.invalidPackets}/${t.unknownPackets} first ${first}`)
      .toBe(`${size}: 23894 23894/0/0 first 1533737161905`)
  }
})
