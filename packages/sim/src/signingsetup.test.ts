// Signing setup against the simulated autopilot: a key provisioned and confirmed, unsigned traffic treated by policy, the
// key changed and signing turned off, a setup that is not confirmed, and the key never shown or recorded.
import { inspect } from 'node:util'
import { expect, it } from 'vitest'
import {
  Heartbeat, MavCmd, MavLinkConnection, MavLinkError, MemoryStream, RADIO_STATUS_ID, RadioStatus, type Received, SigningKey,
  SigningPolicy, TlogRecorder, type TlogSink, TlogTap, UnsignedPolicy, copyInto, delay, toHex,
} from '@flight-deck/mavlink'
import { CommandCall, type SigningResult, SigningSetup, type Target } from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

const VEHICLE: Target = { system: 1, component: 1 }

/** A recording in memory. */
class Sink implements TlogSink {
  /** The writes. */
  readonly writes: Uint8Array[] = []

  /**
   * Keeps the bytes.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    this.writes.push(await Promise.resolve(bytes))
  }

  /** Nothing to close. */
  async close(): Promise<void> {
    await Promise.resolve()
  }

  /**
   * Everything written, in one.
   *
   * @returns the bytes
   */
  all(): Uint8Array {
    const out = new Uint8Array(this.writes.reduce((n, w) => n + w.length, 0))
    let at = 0
    for (const w of this.writes) {
      copyInto(out, w, at)
      at += w.length
    }

    return out
  }
}

/** A simulated vehicle and a ground station on the far end of it (through a tlog tap), both running. */
class Link {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station. */
  readonly gcs: MavLinkConnection
  /** The recording. */
  readonly sink = new Sink()
  /** The recorder. */
  readonly recorder: TlogRecorder

  /** The link, running. */
  constructor() {
    const ends = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(ends[1])
    this.recorder = new TlogRecorder(this.sink)
    this.gcs = new MavLinkConnection(new TlogTap(ends[0], this.recorder))
    void this.gcs.run()
    this.sim.start(10)
  }

  /**
   * A setup on the ground station's connection.
   *
   * @param retries how many times to try again
   * @returns the setup
   */
  setup(retries = 2): SigningSetup {
    return new SigningSetup(this.gcs, VEHICLE, { timeoutMs: 100, retries })
  }

  /**
   * The MAV_RESULT of a command the vehicle answers, or "no answer".
   *
   * @returns the result
   */
  async command(): Promise<string> {
    try {
      const r = await new CommandCall(this.gcs, VEHICLE, { timeoutMs: 60, retries: 1 }).run(MavCmd.REQUEST_MESSAGE, [148.0])

      return `${r}`
    } catch {
      return 'no answer'
    }
  }

  /**
   * Whether the vehicle's next heartbeat comes signed.
   *
   * @returns true when it does
   */
  async heartbeatSigned(): Promise<boolean> {
    const r = await this.gcs.waitFor((x: Received) => x.message instanceof Heartbeat, 200)

    return r !== null && r.packet.signature !== null
  }

  /** Stops both ends and the recording. */
  async stop(): Promise<void> {
    this.sim.stop()
    this.gcs.close()
    await this.recorder.close()
  }
}

/**
 * The policy of a key, RADIO_STATUS taken unsigned.
 *
 * @param key the key
 * @returns the policy
 */
function policy(key: SigningKey): SigningPolicy {
  return new SigningPolicy(key, UnsignedPolicy.acceptListed([RADIO_STATUS_ID]))
}

/**
 * Runs `test`, and stops the link.
 *
 * @param link the link
 * @param test the test
 * @returns what the test returns
 */
async function withLinkOf<T>(link: Link, test: () => Promise<T>): Promise<T> {
  try {
    return await test()
  } finally {
    await link.stop()
  }
}

/**
 * Runs `test` on a new link, and stops the link.
 *
 * @param test the test
 * @returns what the test returns
 */
function withLink<T>(test: (link: Link) => Promise<T>): Promise<T> {
  const link = new Link()

  return withLinkOf(link, () => test(link))
}

it('provisions a key to the simulated vehicle, and signed traffic then works both ways', async () => {
  await withLink(async link => {
    expect(await link.command()).toBe('0')
    expect(await link.heartbeatSigned()).toBe(false)
    const key = SigningKey.random()
    const p = policy(key)
    const result = await link.setup().provision(p)
    expect(`${result.confirmed} ${result.attempts} ${result.result ?? -1}`).toBe('true 1 0')
    expect(link.sim.signing.enabled).toBe(true)
    expect(link.sim.signing.setups).toBe(1)
    expect(link.gcs.signing === p).toBe(true)
    // Both ways signed: the vehicle's telemetry, and a command answered.
    expect(await link.heartbeatSigned()).toBe(true)
    expect(await link.command()).toBe('0')
    expect(p.rejectedSignature + p.rejectedReplay).toBe(0)
  })
})

/**
 * The vehicle's side of the policy: unsigned dropped, RADIO_STATUS taken, a wrong key dropped, USB takes all.
 *
 * @param link the link, signed with "correct horse"
 */
async function vehicleSide(link: Link): Promise<void> {
  // An unsigned command: the vehicle drops it (ArduPilot: not a USB link).
  link.gcs.useSigning(null)
  const before = link.sim.signing.rejectedUnsigned
  expect(await link.command()).toBe('no answer')
  expect(link.sim.signing.rejectedUnsigned > before).toBe(true)
  // RADIO_STATUS is taken unsigned (a radio can't sign).
  const rejected = link.sim.signing.rejectedUnsigned
  await link.gcs.send(new RadioStatus())
  await delay(10)
  expect(link.sim.signing.rejectedUnsigned).toBe(rejected)
  // Signed with another key: dropped as forged.
  link.gcs.useSigning(policy(SigningKey.fromPassphrase('wrong')))
  expect(await link.command()).toBe('no answer')
  expect(link.sim.signing.rejectedSignature > 0).toBe(true)
  // On the vehicle's USB port, unsigned is taken.
  link.sim.signing.setUsb(true)
  link.gcs.useSigning(null)
  expect(await link.command()).toBe('0')
}

it('then treats unsigned traffic by policy: dropped, RADIO_STATUS taken, a wrong key dropped, USB takes all', async () => {
  await withLink(async link => {
    const key = SigningKey.fromPassphrase('correct horse')
    expect((await link.setup().provision(policy(key))).confirmed).toBe(true)
    await vehicleSide(link)
    // The ground station's side: unsigned frames from the vehicle are dropped unless listed.
    link.sim.signing.setKey(SigningKey.none())
    const strict = new SigningPolicy(key)
    link.gcs.useSigning(strict)
    expect(await link.command()).toBe('no answer')
    expect(strict.rejectedUnsigned > 0).toBe(true)
    link.gcs.useSigning(new SigningPolicy(key, UnsignedPolicy.accept))
    expect(await link.command()).toBe('0')
  })
})

it('changes the key over the signed link, and disables signing', async () => {
  await withLink(async link => {
    expect((await link.setup().provision(policy(SigningKey.fromPassphrase('one')))).confirmed).toBe(true)
    // A new key goes signed with the old one.
    const two = policy(SigningKey.fromPassphrase('two'))
    expect((await link.setup().provision(two)).confirmed).toBe(true)
    expect(link.sim.signing.setups).toBe(2)
    expect(await link.command()).toBe('0')
    // An all-zero key WITH a timestamp is a key, as on ArduPilot: signing stays on.
    link.sim.signing.setKey(SigningKey.none(), 1)
    expect(link.sim.signing.enabled).toBe(true)
    link.sim.signing.setKey(SigningKey.fromPassphrase('two'))
    // Disabled: the all-zero key and a zero timestamp, sent signed; then unsigned both ways.
    const off = await link.setup().disable()
    expect(`${off.confirmed} ${off.attempts}`).toBe('true 1')
    expect(link.sim.signing.enabled).toBe(false)
    expect(link.gcs.signing === null).toBe(true)
    expect(await link.heartbeatSigned()).toBe(false)
    expect(await link.command()).toBe('0')
  })
})

/**
 * The code of the MavLinkError `work` fails with, or "" when it does not.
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

  return ''
}

it('leaves the link as it was when nothing confirms, and refuses the all-zero key', async () => {
  await withLink(async link => {
    // A vehicle that does not take the key: tried 1 + retries times, and the link is left unsigned.
    link.sim.signing.ignoreSetup = true
    const r = await link.setup(1).provision(policy(SigningKey.random()))
    expect(`${r.confirmed} ${r.attempts}`).toBe('false 2')
    expect(link.gcs.signing === null).toBe(true)
    expect(await link.command()).toBe('0')
    // A vehicle that signs, and a ground station without its key: the unsigned SETUP_SIGNING is dropped.
    link.sim.signing.setKey(SigningKey.fromPassphrase('theirs'))
    link.sim.signing.ignoreSetup = false
    const off = await link.setup(1).disable()
    expect(off.confirmed).toBe(false)
    expect(link.sim.signing.enabled).toBe(true)
    const other = await link.setup(1).provision(policy(SigningKey.fromPassphrase('mine')))
    expect(other.confirmed).toBe(false)
    expect(link.gcs.signing === null).toBe(true)
    // The all-zero key is not provisioned: that is disable().
    expect(await codeOf(() => link.setup().provision(policy(SigningKey.none())))).toBe('INVALID_KEY')
  })
})

it('confirms a key the vehicle already took', async () => {
  await withLink(async link => {
    // The vehicle took the key before (its answer was lost); the next try's unsigned SETUP_SIGNING is dropped, its signed
    // command is not.
    const key = SigningKey.fromPassphrase('again')
    link.sim.signing.setKey(key)
    const r = await link.setup().provision(policy(key))
    expect(`${r.confirmed} ${r.attempts}`).toBe('true 1')
    expect(link.sim.signing.setups).toBe(0)
  })
})

/**
 * Whether `text` holds `key` as hex or as a list of its numbers.
 *
 * @param text the text
 * @param key the key
 * @returns true when it does
 */
function leaks(text: string, key: Uint8Array): boolean {
  const parts = [...key.slice(0, 8)].map(String)
  // Node's inspect lays a long array of numbers out in padded columns over several lines: the spacing is evened out.
  const flat = text.replaceAll(/\s+/gu, ' ')

  return text.toLowerCase().includes(toHex(key.slice(0, 8)))
    || flat.includes(parts.join(', ')) || flat.includes(parts.join(','))
}

/**
 * Whether `bytes` holds the first 16 bytes of `key` in a row.
 *
 * @param bytes the bytes
 * @param key the key
 * @returns true when it does
 */
function holds(bytes: Uint8Array, key: Uint8Array): boolean {
  for (let i = 0; i + 16 <= bytes.length; i++) {
    if (key.slice(0, 16).every((k, j) => bytes[i + j] === k)) {
      return true
    }
  }

  return false
}

/**
 * The debug form of a value (Pikoc's `{x:?}`): a class's own `toString` when it has one, as in Pikoc; otherwise Node's
 * `inspect`, deep, on one line, every element of an array shown.
 *
 * @param x the value
 * @returns the text
 */
function debug(x: object): string {
  if (x.toString !== Object.prototype.toString && !Array.isArray(x)) {
    return x.toString()
  }

  return inspect(x, { depth: 6, breakLength: Infinity, maxArrayLength: Infinity })
}

/**
 * How a failure is shown: its code, its message and its text form; or what came back, when nothing failed.
 *
 * @param work what to do
 * @returns the text
 */
async function shownFailure(work: () => Promise<SigningResult>): Promise<string> {
  try {
    return `${(await work()).confirmed}`
  } catch (error) {
    return error instanceof MavLinkError ? `${error.code} ${error.message} ${error}` : `${error}`
  }
}

/**
 * Everything a provisioning shows (the result, the policy, the key, the vehicle's signing, the setup, in text and debug
 * form; the debug form is Node's `inspect`, Pikoc's `{x:?}`), and the errors on the way: a refused key, an aborted setup.
 *
 * @param link the link
 * @param key the key
 * @returns the texts
 */
async function shownBy(link: Link, key: SigningKey): Promise<string[]> {
  const p = policy(key)
  const setup = link.setup(0)
  const r = await setup.provision(p)
  expect(r.confirmed).toBe(true)
  const shown = [debug(r), `${p}`, debug(p), `${key}`, debug(key), debug(link.sim.signing), debug(setup)]
  shown.push(await shownFailure(() => setup.provision(policy(SigningKey.none()))))
  const abort = new AbortController()
  abort.abort()
  shown.push(await shownFailure(() => new SigningSetup(link.gcs, VEHICLE, { signal: abort.signal }).provision(p)))

  return shown
}

it('never shows the key in a result, an error or a debug form, and never records it', async () => {
  const key = SigningKey.random()
  const bytes = key.reveal()
  const link = new Link()
  const shown = await withLinkOf(link, () => shownBy(link, key))
  expect(shown.length).toBe(9)

  for (const s of shown) {
    expect(leaks(s, bytes)).toBe(false)
  }
  // The check would see it: the key's bytes as a list, or as hex, do leak.
  expect(leaks(debug([...bytes]), bytes)).toBe(true)
  expect(leaks(`key ${toHex(bytes)}`, bytes)).toBe(true)
  // The recording (sent and received) has the signed traffic and no SETUP_SIGNING: never the key.
  const recorded = link.sink.all()
  expect(recorded.length > 0).toBe(true)
  expect(holds(recorded, bytes)).toBe(false)
  expect(holds(bytes, bytes)).toBe(true)
})
