import { inspect } from 'node:util'
import { expect, it } from 'vitest'
import { MavLinkConnection } from './connection'
import { MemoryStream } from './stream'
import { MavLinkError, MavLinkPacketParser, MavLinkPacketSignature, MavLinkProtocolV2 } from './protocol'
import {
  Rejection, SigningKey, type SigningOptions, SigningPolicy, UnsignedPolicy, carriesKey, signingTimestamp,
} from './signing'
import { toHex } from './bytes'
import { RadioStatus, SetupSigning } from './dialects/common'
import { Heartbeat } from './dialects/minimal'

const KEY = MavLinkPacketSignature.key('secret')
const SECRET = SigningKey.fromPassphrase('secret')
/** The clock of the packets below: their timestamps are 2023's. */
const THEN: SigningOptions = { clock: () => 1_700_000_000_000 }
const SIGNER = new MavLinkProtocolV2(1, 1, MavLinkProtocolV2.IFLAG_SIGNED)

/**
 * A heartbeat signed at `ts`.
 *
 * @param ts ms since 1970
 * @param key the key
 * @param link the link id
 * @returns the frame
 */
function signed(ts: number, key: Uint8Array = KEY, link = 1): Uint8Array {
  return SIGNER.sign(SIGNER.serialize(new Heartbeat(), 0), link, key, ts)
}

const VERDICTS: Record<Rejection, string> = {
  [Rejection.Unsigned]: 'unsigned',
  [Rejection.BadSignature]: 'bad signature',
  [Rejection.Replay]: 'replay',
}

/**
 * What a policy says of a frame.
 *
 * @param policy the policy
 * @param frame the frame
 * @returns `ok`, or why not
 */
function verdict(policy: SigningPolicy, frame: Uint8Array): string {
  const r = policy.check(new MavLinkPacketParser().parse(frame))

  return r === null ? 'ok' : VERDICTS[r]
}

/**
 * Whether `text` holds `key` as hex, as a list of numbers, or as its bytes in a row.
 *
 * @param text the text
 * @param key the key
 * @returns true when it does
 */
function leaks(text: string, key: Uint8Array): boolean {
  const parts = [...key.slice(0, 8)].map(String)
  const lower = text.toLowerCase()
  const asHex = lower.includes(toHex(key)) || lower.includes(toHex(key.slice(0, 8)))

  return asHex || text.includes(parts.join(', ')) || text.includes(parts.join(','))
}

/**
 * The message a wrong-length key gives.
 *
 * @param bytes the key's bytes
 * @returns the error's code and message
 */
function keyError(bytes: Uint8Array): string {
  try {
    void new SigningKey(bytes)
  } catch (error) {
    return error instanceof MavLinkError ? `${error.code}: ${error.message}` : String(error)
  }

  return ''
}

it('never shows a key: its string and debug forms, a policy\'s, a SETUP_SIGNING\'s, an error\'s', () => {
  const key = SigningKey.fromPassphrase('hunter2')
  const bytes = key.reveal()
  expect(bytes.length).toBe(32)
  const policy = new SigningPolicy(key)
  const m = new SetupSigning()
  m.secretKey = [...bytes]
  // Every way a key, a policy or a SETUP_SIGNING is shown: none has the key's bytes in any form.
  const shown = [`${key}`, inspect(key), JSON.stringify(key), `${policy}`, inspect(policy), String(m), inspect(m), inspect([key])]
  for (const s of shown) {
    expect(leaks(s, bytes)).toBe(false)
  }
  expect(`${key}`).toBe('SigningKey(redacted)')
  // The check would see the key: as a list of numbers, or as hex.
  expect(leaks(JSON.stringify([...bytes]), bytes)).toBe(true)
  expect(leaks(toHex(bytes).toUpperCase(), bytes)).toBe(true)
  expect(String(m).includes('secretKey = redacted')).toBe(true)
  // A wrong length is an error that says the length, not the bytes.
  const short = bytes.slice(0, 31)
  const message = keyError(short)
  expect(message).toBe('INVALID_KEY: a signing key is 32 bytes, not 31')
  expect(leaks(message, short)).toBe(false)
})

it('makes keys and monotonic timestamps', () => {
  expect(SigningKey.fromPassphrase('a').equals(SigningKey.fromPassphrase('a'))).toBe(true)
  expect(SigningKey.fromPassphrase('a').equals(SigningKey.fromPassphrase('b'))).toBe(false)
  expect(SigningKey.none().isNone).toBe(true)
  expect(SigningKey.random().isNone).toBe(false)
  expect(SigningKey.random().equals(SigningKey.random())).toBe(false)
  // The same bytes as the node-mavlink-style key from a passphrase.
  expect(toHex(SigningKey.fromPassphrase('secret').reveal())).toBe(toHex(KEY))
  // 10 µs units since 2015-01-01; never twice the same, never backwards, even when the clock stands still or steps back.
  const clock = { now: 1_420_070_400_001 }
  const p = new SigningPolicy(SECRET, UnsignedPolicy.reject, { clock: () => clock.now })
  expect(signingTimestamp(clock.now)).toBe(100)
  expect(p.nextTimestamp()).toBe(101)
  expect(p.nextTimestamp()).toBe(102)
  clock.now = 1_420_070_400_000
  expect(p.nextTimestamp()).toBe(103)
  clock.now = 1_420_070_400_010
  expect(p.nextTimestamp()).toBe(1000)
})

it('signs with its key, link id and next timestamp', () => {
  const p = new SigningPolicy(SECRET, UnsignedPolicy.reject, { linkId: 7, clock: () => 1_700_000_000_000 })
  const frame = p.sign(SIGNER.serialize(new Heartbeat(), 0))
  const packet = new MavLinkPacketParser().parse(frame)
  expect(packet.signature!.linkId).toBe(7)
  expect(packet.signature!.timestamp).toBe(signingTimestamp(1_700_000_000_000) + 1)
  expect(packet.signature!.matches(KEY)).toBe(true)
  expect(carriesKey(frame)).toBe(false)
  expect(carriesKey(new MavLinkProtocolV2().serialize(new SetupSigning(), 0))).toBe(true)
})

it('makes a connection sign what it sends, and switches on a running one', async () => {
  const [a, b] = MemoryStream.pair()
  const gcs = new MavLinkConnection(a, { signing: new SigningPolicy(SECRET) })
  const vehicle = new MavLinkConnection(b, { signing: new SigningPolicy(SECRET) })
  await gcs.send(new Heartbeat())
  gcs.useSigning(null)
  await gcs.send(new Heartbeat())
  // A policy that only checks sends unsigned.
  gcs.useSigning(new SigningPolicy(SECRET, UnsignedPolicy.reject, { signOutgoing: false }))
  await gcs.send(new Heartbeat())
  gcs.close()
  const got: string[] = []
  vehicle.useSigning(null)

  for await (const r of vehicle.messages()) {
    got.push(r.packet.signature === null ? 'unsigned' : 'signed')
  }
  expect(got.join(' ')).toBe('signed unsigned unsigned')
})

it('checks signatures and rejects replays per system, component and link', () => {
  const p = new SigningPolicy(SECRET, UnsignedPolicy.reject, THEN)
  expect(verdict(p, signed(1_700_000_000_000))).toBe('ok')
  expect(verdict(p, signed(1_700_000_000_001))).toBe('ok')
  // The same timestamp again, or an older one: a replay.
  expect(verdict(p, signed(1_700_000_000_001))).toBe('replay')
  expect(verdict(p, signed(1_600_000_000_000))).toBe('replay')
  // Another link has its own timeline (within the window: a minute behind this end's timestamp).
  expect(verdict(p, signed(1_699_999_970_000, KEY, 2))).toBe('ok')
  // A new stream more than a minute behind is a replay too.
  expect(verdict(p, signed(1_699_999_900_000, KEY, 3))).toBe('replay')
  expect(verdict(p, signed(1_700_000_000_005, MavLinkPacketSignature.key('wrong')))).toBe('bad signature')
  // A tampered payload breaks the signature.
  const t = signed(1_700_000_000_009)
  t[10] = t[10]! ^ 1
  expect(verdict(p, t)).toBe('bad signature')
  expect(`${p.rejectedReplay} ${p.rejectedSignature}`).toBe('3 2')
})

it('accepts, lists or rejects unsigned packets', () => {
  const plain = new MavLinkProtocolV2(1, 1).serialize(new Heartbeat(), 0)
  const radio = new MavLinkProtocolV2(1, 1).serialize(new RadioStatus(), 0)
  expect(verdict(new SigningPolicy(SECRET), plain)).toBe('unsigned')
  expect(verdict(new SigningPolicy(SECRET, UnsignedPolicy.accept), plain)).toBe('ok')
  const listed = new SigningPolicy(SECRET, UnsignedPolicy.acceptListed([RadioStatus.MSG_ID]))
  expect(`${verdict(listed, radio)} ${verdict(listed, plain)}`).toBe('ok unsigned')
})

it('makes a connection drop what it doesn\'t trust', async () => {
  const [a, b] = MemoryStream.pair()
  const policy = new SigningPolicy(SECRET, UnsignedPolicy.reject, THEN)
  const gcs = new MavLinkConnection(a, { signing: policy })
  const vehicle = new MavLinkConnection(b)
  await vehicle.send(new Heartbeat())
  await vehicle.sendSigned(new Heartbeat(), KEY, 1, 1_700_000_000_000)
  await vehicle.sendSigned(new Heartbeat(), MavLinkPacketSignature.key('wrong'), 1, 1_700_000_000_001)
  vehicle.close()
  const all = []
  for await (const r of gcs.messages()) {
    all.push(r)
  }
  const n = all.length
  expect(`${n} kept, ${policy.rejectedUnsigned} unsigned, ${policy.rejectedSignature} forged`)
    .toBe('1 kept, 1 unsigned, 1 forged')
})
