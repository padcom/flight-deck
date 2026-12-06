// The router: two vehicles on one connection, one vehicle on two links with one dropped, duplicates detected, frames kept
// whole, and forwarding by the routing rules.
import { expect, it } from 'vitest'
import {
  type ByteStream, Heartbeat, MavLinkConnection, MavLinkError, MavLinkPacketSignature, type MavLinkProtocol, MavLinkProtocolV1,
  MavLinkProtocolV2, MavLinkRouter, MavParamType, MavType, MemoryStream, ParamRequestRead, type Received, SysStatus, delay,
} from '@flight-deck/mavlink'
import {
  ParamEncoding, ParamList, type ParamOptions, ParamRead, ParamWrite, type Target, TypedParamValue, VehicleDiscovery, showParam,
} from '@flight-deck/vehicle'
import { type SimParam, SimulatedAutopilot, defaultSimParams } from './simulator'

/** A stream that passes reads and closes on to another; the subclasses change how it writes. */
class Wrapped implements ByteStream {
  /**
   * A stream around `inner`.
   *
   * @param inner the stream
   */
  constructor(readonly inner: ByteStream) {}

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

  /** Closes the inner stream. */
  close(): void {
    this.inner.close()
  }
}

/** A stream that counts the frames written to it. */
class Tap extends Wrapped {
  /** The frames written. */
  writes = 0

  /**
   * Counts the frame and writes it.
   *
   * @param bytes the frame
   */
  override async write(bytes: Uint8Array): Promise<void> {
    this.writes += 1
    await this.inner.write(bytes)
  }
}

/** A stream whose writes never settle (a TCP peer that vanished with its send buffer full). */
class Stuck extends Wrapped {
  /**
   * Never settles.
   *
   * @returns a promise that never settles
   */
  override write(): Promise<void> {
    return new Promise<void>(() => {
      // never
    })
  }
}

/**
 * A stream whose first write is held until `open()`, and which notes the sequence number of every frame it writes
 * (MAVLink 2 has it in the fifth byte).
 */
class Gate extends Wrapped {
  /** The sequence numbers of the frames written. */
  written: number[] = []
  private first = true
  private opener: (() => void) | null = null

  /**
   * Holds the first write, then writes.
   *
   * @param bytes the frame
   */
  override async write(bytes: Uint8Array): Promise<void> {
    if (this.first) {
      this.first = false
      await new Promise<void>(resolve => {
        this.opener = resolve
      })
    }
    this.written.push(bytes[4]!)
    await this.inner.write(bytes)
  }

  /** Lets the held write go. */
  open(): void {
    const o = this.opener
    this.opener = null
    o?.()
  }
}

/** A stream whose first write fails, as a transient error would, and whose later ones work. */
class Flaky extends Wrapped {
  /** How many writes are still to fail. */
  failures = 1

  /**
   * Fails, or writes.
   *
   * @param bytes the frame
   */
  override async write(bytes: Uint8Array): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1
      throw new Error('a hiccup')
    }
    await this.inner.write(bytes)
  }
}

/** A stream whose writes fail. */
class Broken extends Wrapped {
  /** Fails. */
  override async write(): Promise<void> {
    await Promise.reject(new Error('the link is down'))
  }
}

/** A stream that writes slowly and notes how many writes were going on at once. */
class Slow extends Wrapped {
  /** Writes going on now. */
  inflight = 0
  /** The most writes going on at once. */
  peak = 0
  /** Writes done. */
  writes = 0

  /**
   * A slow stream.
   *
   * @param inner the stream
   * @param ms how long a write takes
   */
  constructor(inner: ByteStream, readonly ms = 5) {
    super(inner)
  }

  /**
   * Writes after `ms`.
   *
   * @param bytes the frame
   */
  override async write(bytes: Uint8Array): Promise<void> {
    this.inflight += 1
    this.peak = Math.max(this.peak, this.inflight)
    await delay(this.ms)
    await this.inner.write(bytes)
    this.writes += 1
    this.inflight -= 1
  }
}

/**
 * Copies everything `from` reads to each stream in `to`, until it ends.
 *
 * @param from where from
 * @param to where to
 */
async function pipe(from: ByteStream, to: ByteStream[]): Promise<void> {
  // eslint-disable-next-line no-await-in-loop -- one read after the other
  for (let chunk = await from.read(); chunk !== null; chunk = await from.read()) {
    // eslint-disable-next-line no-await-in-loop -- one write after the other
    await Promise.all(to.map(t => t.write(chunk!)))
  }
}

/**
 * Vehicle B's parameters.
 *
 * @returns the parameters
 */
function paramsOfB(): SimParam[] {
  return [
    { id: 'FS_THR_ENABLE', value: TypedParamValue.int(2, MavParamType.INT8) },
    { id: 'RTL_ALT', value: TypedParamValue.int(3000, MavParamType.INT32) },
    { id: 'WPNAV_SPEED', value: TypedParamValue.real(500.0, MavParamType.REAL32) },
  ]
}

const FAST: ParamOptions = { quietMs: 40, timeoutMs: 100, retries: 2 }

/**
 * The target of system `system`, component 1.
 *
 * @param system the system id
 * @returns the target
 */
function vehicle(system: number): Target {
  return { system, component: 1 }
}

/**
 * Whether every number differs from the one before it (a sequence number only repeats after 256).
 *
 * @param seqs the numbers
 * @returns true when none repeats the one before
 */
function unique(seqs: number[]): boolean {
  return seqs.every((s, i) => i === 0 || s !== seqs[i - 1])
}

/**
 * A heartbeat frame.
 *
 * @param system the sender
 * @param seq its sequence number
 * @returns the frame
 */
function heartbeatFrame(system: number, seq: number): Uint8Array {
  const h = new Heartbeat()
  h.type = MavType.QUADROTOR

  return new MavLinkProtocolV2(system, 1).serialize(h, seq)
}

/**
 * A PARAM_REQUEST_READ of index 0 for `system`/1.
 *
 * @param system the target system
 * @returns the message
 */
function readFor(system: number): ParamRequestRead {
  const read = new ParamRequestRead()
  read.targetSystem = system
  read.targetComponent = 1
  read.paramIndex = 0

  return read
}

/**
 * A connection on `stream` that speaks as `system`/1.
 *
 * @param stream the stream
 * @param system the system id
 * @returns the connection
 */
function speaker(stream: ByteStream, system: number): MavLinkConnection {
  return new MavLinkConnection(stream, { protocol: new MavLinkProtocolV2(system, 1) })
}

/**
 * Counts what a connection receives, and runs it.
 *
 * @param conn the connection
 * @returns the count, as it goes
 */
function counting(conn: MavLinkConnection): { n: number } {
  const heard = { n: 0 }
  conn.on(() => {
    heard.n += 1
  })
  void conn.run()

  return heard
}

/**
 * The code of the MavLinkError `work` fails with, or "wrote".
 *
 * @param work what to do
 * @returns the code
 */
async function codeOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work()
  } catch (error) {
    return error instanceof MavLinkError ? error.code : `${error}`
  }

  return 'wrote'
}

/**
 * Waits until `done()`, looking every 5 ms, for at most 3 s (a test that waited for a fixed time on a slow or busy machine
 * looked too early).
 *
 * @param done the condition
 */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 600 && !done(); i++) {
    // eslint-disable-next-line no-await-in-loop -- one look after the other
    await delay(5)
  }
}

/** Two simulated vehicles behind one router, each on its own tapped link, and a ground station on the router. */
class TwoVehicles {
  readonly tapA: Tap
  readonly tapB: Tap
  readonly router = new MavLinkRouter()
  readonly simA: SimulatedAutopilot
  readonly simB: SimulatedAutopilot
  readonly gcs: MavLinkConnection
  readonly seen: VehicleDiscovery

  /** Both vehicles and the ground station, running. */
  constructor() {
    const a = MemoryStream.pair()
    const b = MemoryStream.pair()
    this.tapA = new Tap(a[0])
    this.tapB = new Tap(b[0])
    this.router.addLink(this.tapA)
    this.router.addLink(this.tapB)
    this.simA = new SimulatedAutopilot(a[1], defaultSimParams(), 1, 1)
    this.simB = new SimulatedAutopilot(b[1], paramsOfB(), 2, 1)
    this.gcs = new MavLinkConnection(this.router)
    this.seen = new VehicleDiscovery(this.gcs)
    void this.gcs.run()
    this.simA.start(10)
    this.simB.start(10)
  }

  /** Stops it all. */
  stop(): void {
    this.simA.stop()
    this.simB.stop()
    this.gcs.close()
  }
}

it('serves two vehicles on one connection, each reached by its own link', async () => {
  const t = new TwoVehicles()
  await delay(60)
  expect(t.seen.vehicles().map(x => `${x.sysid}/${x.compid} ${MavType.nameOf(x.type) ?? '?'}`).join(','))
    .toBe('1/1 QUADROTOR,2/1 QUADROTOR')
  expect(`${t.router.linksTo(1, 1).join(',')} ${t.router.linksTo(2, 1).join(',')} ${t.router.linksTo(3, 0).length}`)
    .toBe('0 1 0')

  // A request for vehicle 2 goes down its link only, and only its parameters come back.
  const toA = t.tapA.writes
  const listB = await new ParamList(t.gcs, vehicle(2), ParamEncoding.CCast, FAST).run()
  expect(`${listB.count} ${listB.complete} ${listB.params.map(p => p.id).join(',')}`)
    .toBe('3 true FS_THR_ENABLE,RTL_ALT,WPNAV_SPEED')
  expect(t.tapA.writes).toBe(toA)

  const listA = await new ParamList(t.gcs, vehicle(1), ParamEncoding.CCast, FAST).run()
  expect(`${listA.count} ${listA.complete} ${listA.params[0]!.id}`).toBe('35 true ARMING_CHECK')

  // A write to one vehicle changes that vehicle and no other.
  const written = await new ParamWrite(t.gcs, vehicle(2), ParamEncoding.CCast, FAST)
    .run('RTL_ALT', TypedParamValue.int(3500, MavParamType.INT32))
  expect(`${showParam(written.param.value)} ${written.verified}`).toBe('3500 true')
  const rtlA = await new ParamRead(t.gcs, vehicle(1), ParamEncoding.CCast, FAST).run('RTL_ALT')
  const rtlB = await new ParamRead(t.gcs, vehicle(2), ParamEncoding.CCast, FAST).run('RTL_ALT')
  expect(`${showParam(rtlA.value)} ${showParam(rtlB.value)}`).toBe('1500 3500')
  t.stop()
})

/** One vehicle reached by two links into one router, and a ground station on it noting heartbeat sequence numbers. */
class TwoLinks {
  readonly l2: [MemoryStream, MemoryStream]
  readonly router = new MavLinkRouter()
  readonly sim: SimulatedAutopilot
  readonly gcs: MavLinkConnection
  readonly seqs: number[] = []

  /** The vehicle and the ground station, running. */
  constructor() {
    const v = MemoryStream.pair()
    const l1 = MemoryStream.pair()
    this.l2 = MemoryStream.pair()
    this.router.addLink(l1[0])
    this.router.addLink(this.l2[0])
    // The vehicle is reached by both links: what it sends is on both, and what is sent to it goes down both.
    void pipe(v[0], [l1[1], this.l2[1]])
    void pipe(l1[1], [v[0]])
    void pipe(this.l2[1], [v[0]])
    this.sim = new SimulatedAutopilot(v[1])
    this.gcs = new MavLinkConnection(this.router)
    this.gcs.on((r: Received) => {
      if (r.message instanceof Heartbeat) {
        this.seqs.push(r.packet.header.seq)
      }
    })
    void this.gcs.run()
    this.sim.start(10)
  }
}

it('serves one vehicle on two links, delivering once, and goes on when one is dropped', async () => {
  const t = new TwoLinks()
  await delay(120)
  const before = t.seqs.length
  expect(before >= 5).toBe(true)
  // Delivered once each: no sequence number twice in a row, though every frame came twice.
  expect(unique(t.seqs)).toBe(true)
  expect(t.router.duplicateCount() >= before).toBe(true)
  const info = t.router.linkInfo()
  expect(`${info[0]!.up} ${info[1]!.up} ${info[0]!.frames === info[1]!.frames}`).toBe('true true true')

  // One link is dropped; the vehicle is still there, and nothing is missed or doubled.
  t.l2[1].close()
  await delay(60)
  expect(`${t.router.linkInfo()[0]!.up} ${t.router.linkInfo()[1]!.up}`).toBe('true false')
  expect(t.seqs.length > before).toBe(true)
  expect(unique(t.seqs)).toBe(true)
  const list = await new ParamList(t.gcs, vehicle(1), ParamEncoding.CCast, FAST).run()
  expect(`${list.count} ${list.complete}`).toBe('35 true')
  t.sim.stop()
  t.gcs.close()
})

it('drops duplicates, only within the window and only for the same message', async () => {
  const l1 = MemoryStream.pair()
  const l2 = MemoryStream.pair()
  const router = new MavLinkRouter({ dedupeMs: 60 })
  router.addLink(l1[0])
  router.addLink(l2[0])
  const gcs = new MavLinkConnection(router)
  const n = { heard: 0, status: 0 }
  gcs.on((r: Received) => {
    n.heard += r.message instanceof Heartbeat ? 1 : 0
    n.status += r.message instanceof SysStatus ? 1 : 0
  })
  void gcs.run()
  const f = heartbeatFrame(7, 5)
  await l1[1].write(f)
  await l2[1].write(f)
  await delay(15)
  expect(n.heard).toBe(1)
  // A different message with the same sender and sequence number is not a duplicate.
  await l1[1].write(new MavLinkProtocolV2(7, 1).serialize(new SysStatus(), 5))
  await delay(15)
  expect(`${n.heard} ${n.status}`).toBe('1 1')
  // The same frame after the window is a new message (the sequence number went round).
  await delay(100)
  await l2[1].write(f)
  await delay(15)
  expect(n.heard).toBe(2)
  gcs.close()
})

it('keeps frames whole when links interleave', async () => {
  const l1 = MemoryStream.pair()
  const l2 = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(l1[0])
  router.addLink(l2[0])
  const gcs = new MavLinkConnection(router)
  const names: string[] = []
  gcs.on((r: Received) => {
    const m = r.message
    if (m instanceof Heartbeat || m instanceof SysStatus) {
      names.push(`${m instanceof Heartbeat ? 'HEARTBEAT' : 'SYS_STATUS'} from ${r.packet.header.sysid}`)
    }
  })
  void gcs.run()
  const slow = heartbeatFrame(7, 1)
  const quick = new MavLinkProtocolV2(8, 1).serialize(new SysStatus(), 1)
  // Half a frame on one link, a whole one on the other, then the rest: the streams are not mixed.
  await l1[1].write(slow.slice(0, 6))
  await l2[1].write(quick)
  await delay(10)
  await l1[1].write(slow.slice(6, slow.length))
  await delay(10)
  expect(names.join(', ')).toBe('SYS_STATUS from 8, HEARTBEAT from 7')
  gcs.close()
})

/** Three connections, A, B and C (systems 1, 2 and 3, or as given), on three links of a forwarding router. */
class Three {
  readonly router = new MavLinkRouter({ forward: true })
  readonly ends: MemoryStream[] = []
  readonly heard: string[] = []
  readonly conns: MavLinkConnection[]
  readonly gcs: MavLinkConnection

  /**
   * The three and a ground station on the router, all running.
   *
   * @param protocols what A, B and C speak
   * @param hear how a connection takes note of what it received
   */
  constructor(protocols: MavLinkProtocol[], hear: (name: string, r: Received) => string | null) {
    this.conns = protocols.map((protocol, i) => {
      const pair = MemoryStream.pair()
      this.router.addLink(pair[0])
      this.ends.push(pair[1])
      const conn = new MavLinkConnection(pair[1], { protocol })
      const name = 'ABC'[i]!
      conn.on((r: Received) => this.note(hear(name, r)))
      void conn.run()

      return conn
    })
    this.gcs = new MavLinkConnection(this.router)
    void this.gcs.run()
  }

  /**
   * Notes a line, if there is one.
   *
   * @param line the line
   */
  private note(line: string | null): void {
    if (line !== null) {
      this.heard.push(line)
    }
  }

  /** Forgets what was heard. */
  forget(): void {
    this.heard.length = 0
  }
}

/**
 * What a connection of the routing test notes: heartbeats and reads.
 *
 * @param name the connection's name
 * @param r what it received
 * @returns the line, or null
 */
function routed(name: string, r: Received): string | null {
  const m = r.message
  if (m instanceof Heartbeat) {
    return `${name} heartbeat from ${r.packet.header.sysid}`
  }

  return m instanceof ParamRequestRead ? `${name} read for ${m.targetSystem}` : null
}

it('forwards broadcasts to the other links and targeted messages to the link that reaches them', async () => {
  const t = new Three([1, 2, 3].map(s => new MavLinkProtocolV2(s, 1)), routed)
  const [onA, onB, onC] = t.conns as [MavLinkConnection, MavLinkConnection, MavLinkConnection]

  // A broadcast goes to every other link, and not back to the one it came from.
  await onA.send(new Heartbeat())
  await delay(20)
  expect(`${t.heard.length} ${t.heard.includes('B heartbeat from 1')} ${t.heard.includes('C heartbeat from 1')}`)
    .toBe('2 true true')
  // B and C speak, so the router now knows who is where.
  await onB.send(new Heartbeat())
  await onC.send(new Heartbeat())
  await delay(20)
  t.forget()
  // A message for system 2 goes to B's link only; one for an unheard system goes nowhere.
  await onC.send(readFor(2))
  await onC.send(readFor(9))
  await delay(20)
  expect(t.heard.join(', ')).toBe('B read for 2')
  expect(t.router.forwardedCount() > 0).toBe(true)
  t.gcs.close()
})

it('forwards nothing unless asked', async () => {
  const a = MemoryStream.pair()
  const b = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(a[0])
  router.addLink(b[0])
  const onA = speaker(a[1], 1)
  const heard = counting(speaker(b[1], 2))
  const gcs = new MavLinkConnection(router)
  const atGcs = counting(gcs)
  await onA.send(new Heartbeat())
  await delay(20)
  expect(`${heard.n} ${atGcs.n} ${router.forwardedCount()}`).toBe('0 1 0')
  gcs.close()
})

it('passes over a link that fails to take a frame', async () => {
  const good = MemoryStream.pair()
  const bad = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(new Broken(bad[0]))
  router.addLink(good[0])
  const heard = counting(speaker(good[1], 1))
  const gcs = new MavLinkConnection(router)
  await gcs.send(new Heartbeat())
  await delay(20)
  expect(heard.n).toBe(1)
  gcs.close()
})

/**
 * Notes the reads a connection receives, as "read for 2", and runs it.
 *
 * @param conn the connection
 * @returns what it received, as it goes
 */
function readsAt(conn: MavLinkConnection): string[] {
  const reads: string[] = []
  conn.on((r: Received) => {
    const m = r.message
    if (m instanceof ParamRequestRead) {
      reads.push(`read for ${m.targetSystem}`)
    }
  })
  void conn.run()

  return reads
}

it('marks a link that fails to take a frame down, and falls back to the others', async () => {
  const bad = MemoryStream.pair()
  const good = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(new Broken(bad[0]))
  router.addLink(good[0])
  const farBad = speaker(bad[1], 2)
  const atGood = readsAt(speaker(good[1], 5))
  const gcs = new MavLinkConnection(router)
  void gcs.run()
  // System 2 speaks on the link that cannot take frames, so that is where it is routed.
  await farBad.send(new Heartbeat())
  await delay(20)
  expect(router.linksTo(2, 1).join(',')).toBe('0')
  const read = readFor(2)
  await gcs.send(read)
  await delay(20)
  // The frame was not lost: it went to the other link, and the failing one is down and no longer a route.
  expect(atGood.join(',')).toBe('read for 2')
  expect(`${router.linkInfo()[0]!.up} ${router.linkInfo()[1]!.up} ${router.linksTo(2, 1).length}`).toBe('false true 0')
  await gcs.send(read)
  await delay(20)
  expect(atGood.length).toBe(2)
  gcs.close()
})

it('fails to write when no link takes the frame, or there is none', async () => {
  const frame = heartbeatFrame(254, 0)
  const none = new MavLinkRouter()
  expect(await codeOf(() => none.write(frame))).toBe('NO_LINK')

  const bad = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(new Broken(bad[0]))
  expect(await codeOf(() => router.write(frame))).toBe('NO_LINK')
  // Now the link is down, and there is nothing left to try.
  expect(router.linkInfo()[0]!.up).toBe(false)
  expect(await codeOf(() => router.write(frame))).toBe('NO_LINK')
})

it('delivers a repeat of a frame on the same link, a duplicate only on another', async () => {
  const l1 = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(l1[0])
  const gcs = new MavLinkConnection(router)
  const heard = { n: 0 }
  gcs.on((r: Received) => {
    heard.n += r.message instanceof Heartbeat ? 1 : 0
  })
  void gcs.run()
  // One link, the same bytes twice (the sequence number went round): two messages, not a duplicate.
  const f = heartbeatFrame(7, 5)
  await l1[1].write(f)
  await l1[1].write(f)
  await delay(15)
  expect(`${heard.n} ${router.duplicateCount()}`).toBe('2 0')
  gcs.close()
})

it('bounds and expires the senders it remembers', async () => {
  const l = MemoryStream.pair()
  const router = new MavLinkRouter({ maxRoutesPerLink: 50 })
  router.addLink(l[0])

  for (let s = 1; s <= 200; s++) {
    // eslint-disable-next-line no-await-in-loop -- one frame after the other
    await l[1].write(heartbeatFrame(s, 0))
  }
  // (the last sender is heard, and the oldest are gone)
  await until(() => router.linksTo(200, 1).length === 1 && router.routeCount() === 50)
  // 200 senders were heard; the 50 most recent (151 to 200) are kept.
  const lengths = [1, 151, 150].map(s => router.linksTo(s, 1).length).join(' ')
  expect(`${router.routeCount()} ${router.linksTo(200, 1).join(',')} ${lengths}`).toBe('50 0 0 1 0')

  // A sender not heard for longer than routeTtlMs goes when the link next hears anything. (The gap is twice the
  // lifetime, so a slow machine cannot make this fail; the lifetime is not timed against the writes above.)
  const m = MemoryStream.pair()
  const quick = new MavLinkRouter({ routeTtlMs: 100 })
  quick.addLink(m[0])
  await m[1].write(heartbeatFrame(7, 0))
  await until(() => quick.linksTo(7, 1).length === 1)
  expect(quick.linksTo(7, 1).join(',')).toBe('0')
  await delay(220)
  await m[1].write(heartbeatFrame(8, 0))
  await until(() => quick.linksTo(8, 1).length === 1)
  expect(`${quick.routeCount()} ${quick.linksTo(7, 1).length} ${quick.linksTo(8, 1).join(',')}`).toBe('1 0 0')
})

/**
 * The sequence numbers of the next `n` frames a router gives.
 *
 * @param router the router
 * @param n how many
 * @returns the numbers (MAVLink 2 puts the sequence number in the fifth byte)
 */
async function nextSeqs(router: MavLinkRouter, n: number): Promise<number[]> {
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    // eslint-disable-next-line no-await-in-loop -- one read after the other
    out.push((await router.read())![4]!)
  }

  return out
}

it('drops the oldest frames when nobody reads', async () => {
  const l = MemoryStream.pair()
  const router = new MavLinkRouter({ maxQueued: 3 })
  router.addLink(l[0])

  for (let i = 0; i < 10; i++) {
    // eslint-disable-next-line no-await-in-loop -- one frame after the other
    await l[1].write(heartbeatFrame(7, i))
  }
  await delay(20)
  const seqs = await nextSeqs(router, 3)
  expect(`${router.droppedCount()} ${seqs.join(' ')}`).toBe('7 7 8 9')
  router.close()
})

it('keeps the queue small when nobody reads', async () => {
  const l = MemoryStream.pair()
  const router = new MavLinkRouter({ maxQueued: 3 })
  router.addLink(l[0])

  // A hundred times the cap, and nobody reads: what is held stays within twice the cap, not the whole lot.
  for (let i = 0; i < 300; i++) {
    // eslint-disable-next-line no-await-in-loop -- one frame after the other
    await l[1].write(heartbeatFrame(7, i % 256))
  }
  await delay(30)
  expect(`${router.queuedCount()} ${router.queuedSlots() <= 6} ${router.droppedCount()}`).toBe('3 true 297')
  // And what is left are the newest frames (299 is sequence number 43).
  const seqs = await nextSeqs(router, 3)
  expect(`${seqs.join(' ')} ${router.queuedSlots()}`).toBe('41 42 43 0')
  router.close()
})

it('brings a failed link back when it delivers again', async () => {
  const l = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(new Flaky(l[0]))
  const far = speaker(l[1], 2)
  const heard = counting(far)
  const gcs = new MavLinkConnection(router)
  void gcs.run()
  // The first write hits a hiccup: the link is down, and with no other link the write fails.
  const code = await codeOf(() => gcs.send(new Heartbeat()))
  expect(`${code} ${router.linkInfo()[0]!.up}`).toBe('NO_LINK false')
  // The link speaks, so it is alive: it is used again, and the frame goes through.
  await far.send(new Heartbeat())
  await delay(20)
  expect(router.linkInfo()[0]!.up).toBe(true)
  await gcs.send(new Heartbeat())
  await delay(20)
  expect(heard.n).toBe(1)
  gcs.close()
})

it('does not let a stalled link hold up the others, or pile up writes', async () => {
  const slow = MemoryStream.pair()
  const quick = MemoryStream.pair()
  const router = new MavLinkRouter({ maxWaitingWrites: 2 })
  const slowLink = new Slow(slow[0], 120)
  router.addLink(slowLink)
  router.addLink(quick[0])
  const heard = counting(speaker(quick[1], 2))
  // A write goes to every link together and is done when one has it: the quick one has the frame while the slow one is
  // still busy with it. (In JS the far end decodes the frame a few microtasks after the write is done, where Pikoc had it
  // at once: it is waited for, and that the slow link is still busy says the write did not wait for it.)
  await router.write(heartbeatFrame(254, 0))
  await until(() => heard.n === 1)
  expect(`${heard.n} ${slowLink.inflight}`).toBe('1 1')
  // Six more, a millisecond apart, while the slow link is still on the first: it queues two and refuses the other four;
  // the quick link, which finishes each at once, takes all.
  const more: Promise<void>[] = []
  for (let i = 1; i <= 6; i++) {
    more.push(router.write(heartbeatFrame(254, i)))
    // eslint-disable-next-line no-await-in-loop -- a millisecond apart
    await delay(1)
  }
  await Promise.all(more)
  await delay(20)
  expect(`${heard.n} ${router.skippedWrites()}`).toBe('7 4')
  router.close()
})

it('raises options that could not work to 1', () => {
  const router = new MavLinkRouter({ maxRoutesPerLink: 0, maxQueued: -5, maxWaitingWrites: 0, writeTimeoutMs: 0 })
  expect(`${router.maxRoutesPerLink} ${router.maxQueued} ${router.maxWaitingWrites} ${router.writeTimeoutMs}`)
    .toBe('1 1 1 1')
})

it('returns as soon as one link took the frame, though another never settles', async () => {
  const stuck = MemoryStream.pair()
  const good = MemoryStream.pair()
  const router = new MavLinkRouter({ writeTimeoutMs: 400 })
  router.addLink(new Stuck(stuck[0]))
  router.addLink(good[0])
  const heard = counting(speaker(good[1], 2))
  // One link never takes the frame; the other does. The write is done as soon as the healthy link has it, not after the
  // 400 ms the stuck one is given.
  const started = Date.now()
  await router.write(heartbeatFrame(254, 0))
  const took = Date.now() - started
  await delay(10)
  expect(`${took < 1000} ${heard.n}`).toBe('true 1')
  router.close()
})

/**
 * Writes `frame` and notes how it went.
 *
 * @param router the router
 * @param frame the frame
 * @param results where to note "ok" or the error's code
 */
async function tryWrite(router: MavLinkRouter, frame: Uint8Array, results: string[]): Promise<void> {
  const code = await codeOf(() => router.write(frame))
  results.push(code === 'wrote' ? 'ok' : code)
}

/**
 * Notes the sequence numbers of what a connection receives (only of reads when `readsOnly`), and runs it.
 *
 * @param conn the connection
 * @param readsOnly whether only PARAM_REQUEST_READs count
 * @returns the numbers, as they come
 */
function seqsAt(conn: MavLinkConnection, readsOnly: boolean): number[] {
  const seqs: number[] = []
  conn.on((r: Received) => {
    if (!readsOnly || r.message instanceof ParamRequestRead) {
      seqs.push(r.packet.header.seq)
    }
  })
  void conn.run()

  return seqs
}

it('falls back to the other links when the only route never settles', async () => {
  const stuck = MemoryStream.pair()
  const good = MemoryStream.pair()
  const router = new MavLinkRouter({ writeTimeoutMs: 80 })
  router.addLink(new Stuck(stuck[0]))
  router.addLink(good[0])
  const farStuck = speaker(stuck[1], 2)
  const atGood = readsAt(speaker(good[1], 5))
  // System 2 speaks on the stuck link, so that is its route; a frame for it must not wait there forever.
  await farStuck.send(new Heartbeat())
  await delay(20)
  expect(router.linksTo(2, 1).join(',')).toBe('0')
  const started = Date.now()
  await router.write(new MavLinkProtocolV2(254, 1).serialize(readFor(2), 0))
  const took = Date.now() - started
  await delay(20)
  expect(`${took >= 60 && took < 1000} ${atGood.join(',')}`).toBe('true read for 2')
  // And when nothing takes the frame, the write fails once the time is up instead of hanging.
  const only = new MavLinkRouter({ writeTimeoutMs: 50 })
  only.addLink(new Stuck(MemoryStream.pair()[0]))
  expect(await codeOf(() => only.write(heartbeatFrame(254, 1)))).toBe('NO_LINK')
  router.close()
})

it('does not send frames that were told they failed when a stuck write frees up', async () => {
  const g = MemoryStream.pair()
  const gate = new Gate(g[0])
  const router = new MavLinkRouter({ writeTimeoutMs: 60 })
  router.addLink(gate)
  const far = speaker(g[1], 2)
  const seqs = seqsAt(far, false)
  // Four writes: the first sticks on the link, three queue behind it. Each is told it failed.
  const results: string[] = []
  await Promise.all([1, 2, 3, 4].map(i => tryWrite(router, heartbeatFrame(254, i), results)))
  expect(results.join(',')).toBe('NO_LINK,NO_LINK,NO_LINK,NO_LINK')
  // The link speaks, so it counts as alive again, and then the stuck write completes.
  await far.send(new Heartbeat())
  await delay(20)
  expect(router.linkInfo()[0]!.up).toBe(true)
  gate.open()
  await delay(40)
  // Only the frame that was already being written went out; the three that were told they failed did not.
  expect(`${gate.written.join(',')} ${seqs.join(',')} ${router.expiredWrites()}`).toBe('1 1 3')
  router.close()
})

it('does not send a frame on the route after it went by the fallback', async () => {
  const a = MemoryStream.pair()
  const b = MemoryStream.pair()
  const gate = new Gate(a[0])
  const router = new MavLinkRouter({ writeTimeoutMs: 60 })
  router.addLink(gate)
  router.addLink(b[0])
  const farA = speaker(a[1], 2)
  const atA = seqsAt(farA, true)
  const atB = seqsAt(speaker(b[1], 5), true)
  // System 2 is routed through A, whose first write sticks.
  await farA.send(new Heartbeat())
  await delay(20)
  const read = readFor(2)
  const results: string[] = []
  await Promise.all([1, 2, 3].map(i => tryWrite(router, new MavLinkProtocolV2(254, 1).serialize(read, i), results)))
  // Told they were written (to B, after the route timed out), they must not also arrive on A later.
  expect(`${results.join(',')} ${atB.join(',')}`).toBe('ok,ok,ok 1,2,3')
  gate.open()
  await delay(40)
  expect(`${gate.written.join(',')} ${atA.join(',')} ${router.expiredWrites()}`).toBe('1 1 2')
  router.close()
})

/**
 * Whether a packet is signed with `key`, in words.
 *
 * @param r the packet
 * @param key the key
 * @returns "signed correctly" or "not verified"
 */
function signedBy(r: Received, key: Uint8Array): string {
  return r.packet.signature?.matches(key) ? 'signed correctly' : 'not verified'
}

it('routes MAVLink 1 and forwards signed frames untouched', async () => {
  const key = MavLinkPacketSignature.key('passphrase')
  const hear = (name: string, r: Received): string | null => {
    const m = r.message
    if (m instanceof ParamRequestRead) {
      return `${name} read for ${m.targetSystem} (${r.packet.protocol.name()})`
    }

    return m instanceof Heartbeat && r.packet.header.sysid === 9 ? `${name} heartbeat from 9 ${signedBy(r, key)}` : null
  }
  const t = new Three([new MavLinkProtocolV2(1, 1), new MavLinkProtocolV2(2, 1), new MavLinkProtocolV1(3, 1)], hear)
  await t.conns[1]!.send(new Heartbeat())
  await delay(20)
  t.forget()
  // A MAVLink 1 message for system 2, from C: B gets it, and A does not.
  await t.conns[2]!.send(readFor(2))
  await delay(20)
  expect(t.heard.join(', ')).toBe('B read for 2 (MAV_V1)')
  t.forget()
  // A signed broadcast from system 9 reaches the others with its signature intact.
  const nine = speaker(t.ends[0]!, 9)
  await nine.sendSigned(new Heartbeat(), key)
  await delay(20)
  const b = t.heard.includes('B heartbeat from 9 signed correctly')
  const c = t.heard.includes('C heartbeat from 9 signed correctly')
  expect(`${t.heard.length} ${b} ${c}`).toBe('2 true true')
  t.gcs.close()
})

it('writes to a link one frame at a time, in order', async () => {
  const a = MemoryStream.pair()
  const b = MemoryStream.pair()
  const slow = new Slow(b[0])
  const router = new MavLinkRouter({ forward: true })
  router.addLink(a[0])
  router.addLink(slow)
  const seqs = seqsAt(new MavLinkConnection(b[1]), false)
  for (let i = 0; i < 5; i++) {
    // eslint-disable-next-line no-await-in-loop -- one frame after the other
    await a[1].write(heartbeatFrame(7, i))
  }
  await until(() => slow.writes === 5 && seqs.length === 5)
  // Five forwarded frames, one write at a time, in the order they came.
  expect(`${slow.writes} ${slow.peak} ${seqs.join(',')}`).toBe('5 1 0,1,2,3,4')
})

it('keeps reading after every link ended, when asked to', async () => {
  const l1 = MemoryStream.pair()
  const router = new MavLinkRouter({ keepOpen: true })
  router.addLink(l1[0])
  const waiting = router.read()
  l1[1].close()
  await delay(30)
  expect(router.linkInfo()[0]!.up).toBe(false)
  // The only link is gone and the read is still waiting: a new link can bring more.
  const l2 = MemoryStream.pair()
  router.addLink(l2[0])
  await l2[1].write(heartbeatFrame(7, 3))
  const frame = await waiting
  expect(frame?.[4]).toBe(3)
  // Only close() ends it.
  const last = router.read()
  router.close()
  expect(await last).toBe(null)
})

it('ends when every link has ended', async () => {
  const l1 = MemoryStream.pair()
  const l2 = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(l1[0])
  router.addLink(l2[0])
  const waiting = router.read()
  l1[1].close()
  l2[1].close()
  expect(await waiting).toBe(null)
  expect(`${router.linkInfo()[0]!.up} ${router.linkInfo()[1]!.up}`).toBe('false false')
})
