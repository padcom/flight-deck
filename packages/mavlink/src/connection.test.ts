// Connections: over an in-memory pipe (v1 and v2 mixed, signed), a whole capture, incompatibility flags, and the close
// hooks. "work over UDP" is in @flight-deck/transports (udp.test.ts): the UDP stream lives there.
import { expect, it } from 'vitest'
import { MavLinkConnection, packets } from './connection'
import { type ByteStream, MemoryStream } from './stream'
import { MavLinkPacketSignature, MavLinkProtocolV1, MavLinkProtocolV2 } from './protocol'
import { Heartbeat, MavType } from './dialects/minimal'
import { ParamValue } from './dialects/common'
import { delay } from './timers'
import { nodeMavlinkExample } from './testing/fixtures'

it('send and receive over an in-memory pipe, v1 and v2 mixed', async () => {
  const [a, b] = MemoryStream.pair()
  const gcs = new MavLinkConnection(a)
  const vehicle = new MavLinkConnection(b, { protocol: new MavLinkProtocolV1(1, 1) })
  const h = new Heartbeat()
  h.type = MavType.QUADROTOR
  await vehicle.send(h)
  const p = new ParamValue()
  p.paramId = 'ARMING_CHECK'
  p.paramValue = 1
  await vehicle.send(p)
  await gcs.send(new Heartbeat())
  vehicle.close()
  const got: string[] = []
  for await (const r of gcs.messages()) {
    const m = r.message
    if (m instanceof Heartbeat) {
      got.push(`HEARTBEAT type ${m.type} via ${r.packet.protocol.name()} from ${r.packet.header.sysid}`)
    } else if (m instanceof ParamValue) {
      got.push(`PARAM_VALUE ${m.paramId}=${m.paramValue} seq ${r.packet.header.seq}`)
    }
  }
  expect(got.join('; ')).toBe('HEARTBEAT type 2 via MAV_V1 from 1; PARAM_VALUE ARMING_CHECK=1 seq 1')
})

it('sign, and the receiver verifies', async () => {
  const [a, b] = MemoryStream.pair()
  const key = MavLinkPacketSignature.key('secret')
  await new MavLinkConnection(b).sendSigned(new Heartbeat(), key, 3, 1_700_000_000_000)
  b.close()
  let verdict = 'none'
  for await (const p of packets(a)) {
    const s = p.signature
    verdict = s === null ? 'unsigned' : `link ${s.linkId} ${s.matches(key)}`
  }
  expect(verdict).toBe('link 3 true')
})

/**
 * A stream that gives `bytes` in chunks of `size`, then ends (Pikoc's `FileStream` over the file).
 *
 * @param bytes the bytes
 * @param size the chunk size
 * @returns the stream
 */
async function chunked(bytes: Uint8Array, size: number): Promise<ByteStream> {
  const [a, b] = MemoryStream.pair()
  for (let at = 0; at < bytes.length; at += size) {
    // eslint-disable-next-line no-await-in-loop -- one chunk after the other
    await b.write(bytes.slice(at, at + size))
  }
  b.close()

  return a
}

it('decode a whole capture through the default registry', async () => {
  const conn = new MavLinkConnection(await chunked(nodeMavlinkExample('mavlink-v2-3412-packets.bin'), 1000))
  let decoded = 0
  let unknown = 0
  for await (const r of conn.messages()) {
    if (r.message === null) {
      unknown += 1
    } else {
      decoded += 1
    }
  }
  // The splitter skips the 14 frames of messages the registry doesn't know.
  expect(`${decoded}/${unknown}`).toBe('3398/0')
})

it('drop packets with incompatibility flags they don\'t understand', async () => {
  const [a, b] = MemoryStream.pair()
  const gcs = new MavLinkConnection(a)
  // A frame with incompatibility flag 0x02 (undefined), then a normal one.
  const odd = new MavLinkConnection(b, { protocol: new MavLinkProtocolV2(1, 1, 0x02) })
  await odd.send(new Heartbeat())
  await new MavLinkConnection(b).send(new Heartbeat())
  b.close()
  const all = []
  for await (const r of gcs.messages()) {
    all.push(r)
  }
  const n = all.length
  expect(n).toBe(1)
})

/** A stream that counts its closes. */
class CountingStream implements ByteStream {
  /** How many times it was closed. */
  closes = 0

  /**
   * A counting stream.
   *
   * @param inner the stream it passes everything to
   */
  constructor(private readonly inner: ByteStream) {}

  /**
   * The inner stream's next bytes.
   *
   * @returns the bytes
   */
  read(): Promise<Uint8Array | null> {
    return this.inner.read()
  }

  /**
   * Writes to the inner stream.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    await this.inner.write(bytes)
  }

  /** Counts, and closes the inner stream. */
  close(): void {
    this.closes += 1
    this.inner.close()
  }
}

/**
 * A close hook that notes its name after a moment (the closing waits for it, or not).
 *
 * @param ran the names noted
 * @param name its name
 * @param ms how long it takes
 */
async function mark(ran: string[], name: string, ms: number): Promise<void> {
  await delay(ms)
  ran.push(name)
}

/**
 * A connection over a counting stream.
 *
 * @returns the stream and the connection
 */
function counted(): { stream: CountingStream, conn: MavLinkConnection } {
  const stream = new CountingStream(MemoryStream.pair()[0])

  return { stream, conn: new MavLinkConnection(stream) }
}

it('run every close hook once, then close the stream', async () => {
  const { stream, conn } = counted()
  const ran: string[] = []
  conn.onClose(() => mark(ran, 'first', 0))
  conn.onClose(() => mark(ran, 'second', 0))
  // close() starts the hooks and closes at once, and does not wait for them
  conn.close()
  expect(stream.closes).toBe(1)
  await delay(20)
  conn.close()
  await delay(20)
  expect(ran.join(',')).toBe('first,second')
  expect(stream.closes).toBe(2)
})

it('shut down: wait for every close hook, in order, then close', async () => {
  const { stream, conn } = counted()
  const ran: string[] = []
  conn.onClose(() => mark(ran, 'slow', 50))
  conn.onClose(() => mark(ran, 'last', 0))
  await conn.shutdown()
  // both ran, in order, each waited for, and the stream closed after them
  expect(ran.join(',')).toBe('slow,last')
  expect(stream.closes).toBe(1)
})

it('shut down: give up on a hook that never ends after a second, and close', async () => {
  const { stream, conn } = counted()
  const ran: string[] = []
  // the first never ends within the second the shutdown allows (it is over after 2.5 s, long after the test), the
  // second is not reached
  conn.onClose(() => mark(ran, 'never', 2500))
  conn.onClose(() => mark(ran, 'after', 0))
  const began = Date.now()
  await conn.shutdown()
  const took = Date.now() - began
  expect(stream.closes).toBe(1)
  expect(took >= 900).toBe(true)
  expect(took < 1500).toBe(true)
  expect(ran.length).toBe(0)
})

it('shut down: a second call waits for the first and the stream is not closed early', async () => {
  const { stream, conn } = counted()
  const ran: string[] = []
  conn.onClose(() => mark(ran, 'slow', 150))
  const first = conn.shutdown()
  await delay(20)
  // the stream is not closed while the hook is out, and the second call is not done before the first
  expect(stream.closes).toBe(0)
  const second = conn.shutdown()
  await delay(20)
  expect(stream.closes).toBe(0)
  await second
  expect(ran.join(',')).toBe('slow')
  expect(stream.closes).toBe(1)
  await first
  expect(stream.closes).toBe(1)
})

it('do not run a close hook that was taken off', async () => {
  const { stream, conn } = counted()
  const ran: string[] = []
  const off = conn.onClose(() => mark(ran, 'taken off', 0))
  conn.onClose(() => mark(ran, 'kept', 0))
  off()
  conn.close()
  await delay(20)
  expect(ran.join(',')).toBe('kept')
  expect(stream.closes).toBe(1)
})
