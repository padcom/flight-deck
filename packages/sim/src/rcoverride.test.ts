// The RC override sender, against the simulated vehicle's overrides.
import {
  type ByteStream, MavLinkConnection, MavLinkError, MavLinkProtocolV2, MemoryStream, RcChannelsOverride, delay,
} from '@flight-deck/mavlink'
import { NO_OVERRIDE, RELEASE_TRIES, RcOverride } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot } from './simulator'

const N = NO_OVERRIDE

/** The ground station's end of the link, whose writes can be made to fail (a number of them, counted down). */
class FlakyStream implements ByteStream {
  failWrites = 0
  attempts = 0
  /** Every write takes this long (ms) before it is made. */
  slowMs = 0
  /**
   * Fails the next writes of a RELEASE frame, and only those (a pulse frame goes through), so that a test can say "the
   * release fails twice" however many pulse frames come before it. Counted down.
   */
  failReleases = 0

  /**
   * A link.
   *
   * @param inner the end it is
   */
  constructor(readonly inner: ByteStream) {}

  /**
   * A frame that lets go of channel 3: its pulse is 0 (channels 1 to 8 are released with 0; a pulse is never 0, and
   * "leave it" is 65535) as two little endian bytes at payload offset 4, and the payload begins at byte 10 of a v2
   * frame. (The tests that use it override channel 3.)
   *
   * @param bytes the frame
   * @returns true when it is
   */
  isReleaseOfChannel3(bytes: Uint8Array): boolean {
    return bytes.length > 15 && bytes[14] === 0 && bytes[15] === 0
  }

  /**
   * Fails the next `n` writes of a release frame.
   *
   * @param n how many
   */
  failNextReleases(n: number): void {
    this.failReleases = n
  }

  /**
   * The next bytes.
   *
   * @returns them, or null at the end
   */
  read(): Promise<Uint8Array | null> {
    return this.inner.read()
  }

  /**
   * Writes, slowly or not, or fails to.
   *
   * @param bytes what to write
   */
  async write(bytes: Uint8Array): Promise<void> {
    this.attempts += 1

    if (this.slowMs > 0) {
      await delay(this.slowMs)
    }
    const failure = this.failure(bytes)
    if (failure !== null) {
      throw failure
    }
    await this.inner.write(bytes)
  }

  /**
   * Whether a write fails, counting it down.
   *
   * @param bytes what is written
   * @returns the error it fails with, or null
   */
  private failure(bytes: Uint8Array): Error | null {
    if (this.failWrites > 0) {
      this.failWrites -= 1

      return new Error('the link is down')
    }
    if (this.failReleases > 0 && this.isReleaseOfChannel3(bytes)) {
      this.failReleases -= 1

      return new Error('the link is down for the release')
    }

    return null
  }

  /** Ends the link. */
  close(): void {
    this.inner.close()
  }
}

/** How a rig is made. */
interface RigOptions {
  sysid?: number
  rateHz?: number
  silenceMs?: number
  signal?: AbortSignal | null
}

/**
 * A ground station (system 255, which the vehicle takes overrides from) and a vehicle whose radio has the first 16
 * channels at rest.
 */
class Rig {
  readonly sim: SimulatedAutopilot
  readonly gcs: MavLinkConnection
  readonly over: RcOverride
  readonly link: FlakyStream

  /**
   * Connects the two and starts them (not the sender).
   *
   * @param options the ground station's system id, and the sender's rate, silence and signal
   */
  constructor(options: RigOptions = {}) {
    const o = { sysid: 255, rateHz: 25, silenceMs: 300, signal: null, ...options }
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.sim.rc = [1500, 1500, 1000, 1500, ...Array.from({ length: 12 }, () => 1000)]
    this.link = new FlakyStream(gcsEnd)
    this.gcs = new MavLinkConnection(this.link, { protocol: new MavLinkProtocolV2(o.sysid, 190) })
    const { rateHz, silenceMs, signal } = o
    this.over = new RcOverride(this.gcs, { system: 1, component: 1 }, { rateHz, silenceMs, signal })
    void this.gcs.run()
    this.sim.start(1000)
  }

  /** Releases, and stops the two. */
  close(): void {
    void this.over.release()
    this.sim.stop()
    this.gcs.close()
  }
}

/**
 * The pulses as `RC_CHANNELS` would say them, the first `n`.
 *
 * @param rig the rig
 * @param n how many
 * @returns them, joined with commas
 */
function pulsesOf(rig: Rig, n: number): string {
  return rig.sim.rcOverride.pulses().slice(0, n).join(',')
}

/**
 * One frame sent by hand (not by the helper): the override of channel 3, as `pulse`.
 *
 * @param rig the rig
 * @param pulse the pulse
 */
async function sendByHand(rig: Rig, pulse: number): Promise<void> {
  const m = new RcChannelsOverride()
  m.targetSystem = 1
  m.targetComponent = 1

  for (let i = 1; i <= 18; i++) {
    Object.assign(m, { [`chan${i}Raw`]: i === 3 ? pulse : 65535 })
  }
  await rig.gcs.send(m)
}

/**
 * "ok" when a number is within bounds, else what was measured and against what, so that a failure says which and by
 * how much.
 *
 * @param what what the number is
 * @param n the number
 * @param low the least it may be
 * @param high the most it may be
 * @returns "ok", or what is wrong
 */
function within(what: string, n: number, low: number, high: number): string {
  return n >= low && n <= high ? 'ok' : `${what}: ${n} is not ${low} to ${high}`
}

/**
 * The time on the sender's clock (whole ms).
 *
 * @returns it
 */
function now(): number {
  return Math.trunc(performance.now())
}

/**
 * Keeps the sender fed (`set` again and again) until the vehicle has received its first frame, and no longer. The
 * silence is counted from the last `set`, and the first round is a period after the start: a runner that stalls for
 * more than the silence of a short test (100 ms) makes that round late, and the run ends as silent with NOTHING sent,
 * so that there is nothing to release (right, and not what the test is about). Waiting for the frame, not for a time,
 * takes the stall out. (Bounded: 2 s.)
 *
 * @param rig the rig
 * @param pulses what to set
 * @returns when the LAST `set` was (ms on the clock of `performance.now()`), for a test that checks how soon the
 * sender lets go after it
 */
async function feedUntilTheVehicleHasAFrame(rig: Rig, pulses: number[]): Promise<number> {
  let lastSet = now()
  for (let i = 0; i < 400 && rig.sim.rcOverride.frames === 0; i++) {
    lastSet = now()
    rig.over.set(pulses)
    // eslint-disable-next-line no-await-in-loop -- one look after the other
    await delay(5)
  }

  return lastSet
}

/**
 * Waits until `done` says so (bounded: 800 looks 5 ms apart, 4 s), in place of a time that a stalled runner can overrun.
 *
 * @param done whether it is over
 */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 800 && !done(); i++) {
    // eslint-disable-next-line no-await-in-loop -- one look after the other
    await delay(5)
  }
}

/**
 * Waits until the sender has stopped for its silence and its release has been written.
 *
 * @param rig the rig
 */
async function untilItHasReleasedForSilence(rig: Rig): Promise<void> {
  await until(() => rig.over.why === 'silent' && rig.over.released !== 0)
}

/**
 * Whether `set` refuses `pulses` as INVALID_VALUE.
 *
 * @param rig the rig
 * @param pulses what to set
 * @returns 1 when it does, else 0
 */
function refusal(rig: Rig, pulses: number[]): number {
  try {
    rig.over.set(pulses)
  } catch (error) {
    return error instanceof MavLinkError && error.code === 'INVALID_VALUE' ? 1 : 0
  }

  return 0
}

/**
 * Starts the sender of `rig` on channel 3 at `pulse`, and lets it run for 100 ms.
 *
 * @param rig the rig
 * @param pulse the pulse
 */
async function startOnChannel3(rig: Rig, pulse = 1500): Promise<void> {
  rig.over.start()
  rig.over.set([N, N, pulse])
  await delay(100)
}

it('is waited for by a shutdown when its release is already out and slow', async () => {
  const rig = new Rig()
  await startOnChannel3(rig)
  rig.link.slowMs = 250
  // the release is under way (not awaited), and the shutdown comes behind it: it must not close the stream under the frame
  void rig.over.release()
  await delay(20)
  const began = Date.now()
  await rig.gcs.shutdown()
  const took = Date.now() - began
  const { released } = rig.over
  const pulses = pulsesOf(rig, 3)
  rig.sim.stop()
  expect(released).toBe(1)
  expect(pulses).toBe('1500,1500,1000')
  // it waited for the slow write (about 230 ms were left of it)
  expect(took >= 150).toBe(true)
})

/**
 * The frames of pulses (not releases) the vehicle has got.
 *
 * @param rig the rig
 * @returns how many
 */
function pulseFramesOf(rig: Rig): number {
  return rig.sim.rcOverride.frames - rig.sim.rcOverride.releases
}

it('sends no pulse frame after the release, whatever is in flight and whatever the caller does', async () => {
  const rig = new Rig()
  await startOnChannel3(rig)
  // writes are slow, so a pulse frame is out when the shutdown comes, and the caller goes on calling set
  rig.link.slowMs = 30
  await delay(60)
  // what the vehicle had got BEFORE the shutdown began (the baseline of what must not grow)
  const pulseFramesBefore = pulseFramesOf(rig)
  await rig.gcs.shutdown()
  const pulseFramesAtShutdown = pulseFramesOf(rig)
  for (let i = 0; i < 25; i++) {
    rig.over.set([N, N, 1500])
    // eslint-disable-next-line no-await-in-loop -- one set after the other
    await delay(40)
  }
  const { releases } = rig.sim.rcOverride
  const pulseFrames = pulseFramesOf(rig)
  const pulses = pulsesOf(rig, 3)
  const { released } = rig.over
  rig.sim.stop()
  // from the shutdown on the vehicle gets at most the one pulse frame that was already being written (writes take 30 ms
  // here), and for a second after it none; no release but the one; and the channel is the radio's (which is what matters)
  expect(pulseFramesAtShutdown - pulseFramesBefore <= 1).toBe(true)
  expect(pulseFrames).toBe(pulseFramesAtShutdown)
  expect(releases).toBe(1)
  expect(released).toBe(1)
  expect(pulses).toBe('1500,1500,1000')
})

it('refuses to start while its connection is shutting down', async () => {
  const rig = new Rig()
  await startOnChannel3(rig)
  const done = rig.gcs.shutdown()
  // (during the grace the stream is still open: a new run would write pulses nothing could let go of)
  await delay(40)
  rig.over.start()
  rig.over.set([N, N, 1700])
  await done
  const { running, why } = rig.over
  const pulsesAfter = pulsesOf(rig, 3)
  const framesAfter = rig.sim.rcOverride.frames
  await delay(300)
  const framesLater = rig.sim.rcOverride.frames
  rig.sim.stop()
  expect(running).toBe(false)
  expect(why).toBe('closed')
  expect(pulsesAfter).toBe('1500,1500,1000')
  expect(framesLater).toBe(framesAfter)
})

it('is waited for by a shutdown when the silence began a release that is retried', async () => {
  const rig = new Rig({ silenceMs: 100 })
  rig.over.start()
  await feedUntilTheVehicleHasAFrame(rig, [N, N, 1500])
  // the link is down for the release the silence starts, twice: it is retried, a period apart. Only RELEASE frames fail
  // (the pulse frames until the silence go through), so that the two failures are the release's, and not used up by the
  // pulses before it
  rig.link.failNextReleases(2)
  // no set from here: the silence begins in 100 ms, and the shutdown comes while its release is being tried
  await until(() => rig.over.why === 'silent')
  await rig.gcs.shutdown()
  const failuresLeft = rig.link.failReleases
  const { released, why } = rig.over
  const pulses = pulsesOf(rig, 3)
  rig.sim.stop()
  expect(why).toBe('silent')
  // both failures were the release's (it WAS retried, and the third try is what got out)
  expect(failuresLeft).toBe(0)
  expect(released).toBe(1)
  expect(pulses).toBe('1500,1500,1000')
})

it('sends nothing when its signal is aborted, before it is made or before it starts', async () => {
  // aborted before the sender is made: the abort event will never come, and the sender must look at the signal itself
  const before = new AbortController()
  before.abort()
  const a = new Rig({ signal: before.signal })
  a.over.start()
  a.over.set([N, N, 1500])
  // aborted between the sender and its start
  const between = new AbortController()
  const b = new Rig({ signal: between.signal })
  between.abort()
  await delay(20)
  b.over.start()
  b.over.set([N, N, 1500])
  await delay(200)
  const seen = {
    framesA: a.sim.rcOverride.frames, framesB: b.sim.rcOverride.frames, runningA: a.over.running, runningB: b.over.running,
    whyA: a.over.why, pulsesB: pulsesOf(b, 3),
  }
  a.close()
  b.close()
  expect(seen).toEqual({ framesA: 0, framesB: 0, runningA: false, runningB: false, whyA: 'aborted', pulsesB: '1500,1500,1000' })
})

it('releases and stops when its signal aborts while it sends', async () => {
  const stop = new AbortController()
  const rig = new Rig({ signal: stop.signal })
  await startOnChannel3(rig)
  const during = pulsesOf(rig, 3)
  stop.abort()
  await delay(100)
  const after = pulsesOf(rig, 3)
  const { released, running, why } = rig.over
  const { frames } = rig.sim.rcOverride
  // it does not start again with the signal aborted
  rig.over.start()
  rig.over.set([N, N, 1700])
  await delay(100)
  const framesThen = rig.sim.rcOverride.frames
  rig.close()
  expect(during).toBe('1500,1500,1500')
  expect(after).toBe('1500,1500,1000')
  expect(released).toBe(1)
  expect(running).toBe(false)
  expect(why).toBe('aborted')
  expect(framesThen).toBe(frames)
})

it('drops the release of the run before when it is started again', async () => {
  const rig = new Rig()
  await startOnChannel3(rig)
  // the link is down: the release is tried again, a period apart
  rig.link.failWrites = 1000
  void rig.over.release()
  await delay(60)
  rig.link.failWrites = 0
  rig.over.start()
  rig.over.set([N, N, 1200])
  await delay(60)
  rig.over.set([N, N, 1200])
  await delay(250)
  const pulses = pulsesOf(rig, 3)
  const { released, releaseFailed, running } = rig.over
  rig.close()
  // the old release did not land on the new pulses, and did not give up as if it had failed
  expect(released).toBe(0)
  expect(releaseFailed).toBe(false)
  expect(running).toBe(true)
  expect(pulses).toBe('1500,1500,1200')
})

it('sends what it is given, and the vehicle obeys it as its radio', async () => {
  const rig = new Rig()
  rig.over.start()
  rig.over.set([N, N, 1500])
  await delay(250)
  rig.over.set([N, N, 1500])
  await delay(50)
  const { frames } = rig.sim.rcOverride
  const pulses = pulsesOf(rig, 4)
  rig.close()
  expect(frames > 3).toBe(true)
  // channel 3 is the override's, the others are the radio's own
  expect(pulses).toBe('1500,1500,1500,1500')
})

it('never sends faster than its rate, and holds the rate to 10 to 50 a second', async () => {
  const fast = new Rig({ rateHz: 100_000 })
  const slow = new Rig({ rateHz: 1 })
  expect([fast.over.rateHz, fast.over.periodMs, slow.over.rateHz, slow.over.periodMs]).toEqual([50, 20, 10, 100])
  fast.over.start()
  const began = now()
  for (let i = 0; i < 10; i++) {
    fast.over.set([1500])
    // eslint-disable-next-line no-await-in-loop -- one set after the other
    await delay(100)
  }
  const elapsed = now() - began
  const { frames } = fast.sim.rcOverride
  const { closestMs, periodMs } = fast.over
  fast.close()
  slow.close()
  // 50 a second over the time measured: not less than 0.6 of it, not more than the rate allows. The lower bound catches a
  // sender that is silent or sends at half the rate (the interval-based sender before the schedule sent about 22 of 50);
  // it does NOT detect a drift of the period per round, which the schedule's catch-up hides by design. It is 0.6 and not
  // more because a runner that stalls for more than three periods makes the sender start its schedule again, and a second
  // of a loaded CI machine may lose a few frames that way. A failure says which bound, and the numbers.
  const expected = 50 * elapsed / 1000
  expect(within(`frames in ${elapsed} ms`, frames, expected * 60 / 100, expected * 105 / 100 + 1)).toBe('ok')
  // and no two frames in a burst: the sender never starts a round sooner than half the period (10 ms) after the one
  // before, and a clock of whole milliseconds and a timer that fires a millisecond or two early read that 10 as 8 or 9.
  // A quarter of the period (5 ms) is far from that and still far above what a burst is
  expect(within('closest gap in ms', closestMs, periodMs / 4, periodMs * 10)).toBe('ok')
})

it('holds the silence it allows to 100 ms to a second', () => {
  const short = new Rig({ silenceMs: 1 })
  const long = new Rig({ silenceMs: 60_000 })
  expect(short.over.silenceMs).toBe(100)
  expect(long.over.silenceMs).toBe(1000)
  short.close()
  long.close()
})

it('refuses what is not a pulse, and changes nothing for it', async () => {
  const rig = new Rig()
  rig.over.start()
  rig.over.set([1500])
  const bad = [[799], [2201], [0], [65535], Array.from({ length: 17 }, () => 1500)]
  const refused = bad.reduce((n, pulses) => n + refusal(rig, pulses), 0)
  await delay(150)
  const pulses = pulsesOf(rig, 1)
  rig.close()
  expect(refused).toBe(bad.length)
  // what was given before is what is sent: the refused ones changed nothing
  expect(pulses).toBe('1500')
})

it('releases once and stops when set is not called in time', async () => {
  const rig = new Rig({ silenceMs: 100 })
  rig.over.start()
  const lastSet = await feedUntilTheVehicleHasAFrame(rig, [N, N, 1500])
  const during = pulsesOf(rig, 3)
  // no set from here: the sender lets go after 100 ms
  await untilItHasReleasedForSilence(rig)
  const taken = now() - lastSet
  const framesThen = rig.sim.rcOverride.frames
  await delay(300)
  const framesLater = rig.sim.rcOverride.frames
  const after = pulsesOf(rig, 3)
  const { running, why, released } = rig.over
  const vehicleReleases = rig.sim.rcOverride.releases
  rig.close()
  expect({ during, running, why, released, vehicleReleases })
    .toEqual({ during: '1500,1500,1500', running: false, why: 'silent', released: 1, vehicleReleases: 1 })
  // HOW SOON it lets go is the safety of it: a caller that froze must not hold the sticks until the vehicle's own 3 s
  // (RC_OVERRIDE_TIME) lapses. The silence is 100 ms; 2 s is far above it (a runner's stall of that length is not the
  // sender's) and well below the 3 s.
  expect(within('ms from the last set to the release', taken, 0, 2000)).toBe('ok')
  // the radio's own channel again, at once (not after the vehicle's 3 s), and no frame after the release
  expect(after).toBe('1500,1500,1000')
  expect(framesLater).toBe(framesThen)
})

it('keeps sending while set is called', async () => {
  // (300 ms of silence allowed, 400 ms of sets: the sender outlives its silence only because of them)
  const rig = new Rig({ silenceMs: 300 })
  rig.over.start()

  for (let i = 0; i < 10; i++) {
    rig.over.set([N, N, 1500 + i])
    // eslint-disable-next-line no-await-in-loop -- one set after the other
    await delay(40)
  }
  const { running } = rig.over
  rig.close()
  expect(running).toBe(true)
})

it('sends one release frame, and only when something was sent', async () => {
  const rig = new Rig()
  // nothing sent yet: nothing to release
  void rig.over.release()
  expect(rig.over.released).toBe(0)
  rig.over.start()
  rig.over.set([N, N, 1500])
  await delay(150)
  void rig.over.release()
  void rig.over.release()
  await delay(100)
  const { released, running, why } = rig.over
  const pulses = pulsesOf(rig, 3)
  const vehicleReleases = rig.sim.rcOverride.releases
  rig.close()
  expect(released).toBe(1)
  expect(running).toBe(false)
  expect(why).toBe('released')
  expect(vehicleReleases).toBe(1)
  expect(pulses).toBe('1500,1500,1000')
})

it('overrides channels 9 to 16 and releases them with 65534', async () => {
  const rig = new Rig()
  rig.over.start()
  rig.over.set([N, N, N, N, N, N, N, N, 1700, N, N, N, N, N, N, 1900])
  await delay(150)
  const during = rig.sim.rcOverride.pulses()
  void rig.over.release()
  await delay(100)
  const after = rig.sim.rcOverride.pulses()
  rig.close()
  expect(`${during[8]},${during[15]}`).toBe('1700,1900')
  expect(`${after[8]},${after[15]}`).toBe('1000,1000')
})

it('counts a clock that steps back as silence', async () => {
  const rig = new Rig()
  await startOnChannel3(rig)
  const during = rig.over.running
  // the clock goes back to the beginning of time: the time since `set` is negative, and that is expired, not "just now"
  rig.over.clock = () => 0
  await delay(100)
  const { running, why, released } = rig.over
  const pulses = pulsesOf(rig, 3)
  rig.close()
  expect(during).toBe(true)
  expect(running).toBe(false)
  expect(why).toBe('silent')
  expect(released).toBe(1)
  expect(pulses).toBe('1500,1500,1000')
})

it('sends nothing after a restart until it is given something new', async () => {
  const rig = new Rig()
  await startOnChannel3(rig, 1900)
  await rig.over.release()
  const before = rig.sim.rcOverride.frames
  rig.over.start()
  await delay(150)
  const idle = rig.sim.rcOverride.frames
  const idleSent = rig.over.sent
  const idlePulses = pulsesOf(rig, 3)
  rig.over.set([N, N, 1200])
  await delay(100)
  const pulses = pulsesOf(rig, 3)
  rig.close()
  // the 1900 of the first run is not sent again; only the new set is
  expect(idle).toBe(before)
  expect(idleSent > 0).toBe(true)
  expect(idlePulses).toBe('1500,1500,1000')
  expect(pulses).toBe('1500,1500,1200')
})

it('releases a channel that goes from a pulse to NO_OVERRIDE, it does not leave it', async () => {
  const rig = new Rig()
  rig.over.start()
  rig.over.set([N, N, 1500, N, N, N, N, N, 1700])
  await delay(100)
  const during = `${pulsesOf(rig, 3)}:${rig.sim.rcOverride.pulses()[8]}`
  // channels 3 and 9 are the radio's again: 65535 would have left the vehicle holding 1500 and 1700 for its whole
  // override time
  rig.over.set([N, N, N])
  await delay(100)
  const after = `${pulsesOf(rig, 3)}:${rig.sim.rcOverride.pulses()[8]}`
  const { running } = rig.over
  rig.close()
  expect(during).toBe('1500,1500,1500:1700')
  expect(after).toBe('1500,1500,1000:1000')
  expect(running).toBe(true)
})

it('tries a release that failed again, and does not forget it', async () => {
  const rig = new Rig()
  await startOnChannel3(rig)
  // two writes fail, the third gets out
  rig.link.failWrites = 2
  await rig.over.release()
  const { released, failed } = rig.over
  const pulses = pulsesOf(rig, 3)
  expect(released).toBe(1)
  expect(failed).toBe(2)
  expect(pulses).toBe('1500,1500,1000')
  rig.close()

  // a link that stays down: given up (and said so) after RELEASE_TRIES, still owed, and sent by the next release
  const down = new Rig()
  await startOnChannel3(down)
  down.link.failWrites = 1000
  await down.over.release()
  const gaveUp = down.over.releaseFailed
  const none = down.over.released
  const { attempts } = down.link
  down.link.failWrites = 0
  await down.over.release()
  const later = down.over.released
  const laterPulses = pulsesOf(down, 3)
  down.close()
  expect({ gaveUp, none, later, laterPulses }).toEqual({ gaveUp: true, none: 0, later: 1, laterPulses: '1500,1500,1000' })
  expect(attempts >= RELEASE_TRIES).toBe(true)
})

it('releases when the connection is closed', async () => {
  const rig = new Rig()
  await startOnChannel3(rig)
  rig.gcs.close()
  await delay(50)
  const { releases } = rig.sim.rcOverride
  const { released, running } = rig.over
  const pulses = pulsesOf(rig, 3)
  rig.close()
  expect(running).toBe(false)
  expect(released).toBe(1)
  expect(releases).toBe(1)
  expect(pulses).toBe('1500,1500,1000')
})

it('takes no override from a sender outside MAV_GCS_SYSID .. MAV_GCS_SYSID_HI', async () => {
  const rig = new Rig({ sysid: 254 })
  rig.over.start()
  rig.over.set([N, N, 1500])
  await delay(200)
  const { refused, frames } = rig.sim.rcOverride
  const pulses = pulsesOf(rig, 3)
  rig.close()
  // (254 is the library's default id: a caller must give the connection the id the vehicle takes, 255)
  expect(refused > 0).toBe(true)
  expect(frames).toBe(0)
  expect(pulses).toBe('1500,1500,1000')
})

it('lets go of a channel after RC_OVERRIDE_TIME when the frames stop', async () => {
  const rig = new Rig()
  rig.sim.rcOverride.overrideTimeMs = 300
  await sendByHand(rig, 1500)
  await delay(100)
  const inTime = pulsesOf(rig, 3)
  await delay(350)
  const after = pulsesOf(rig, 3)
  rig.close()
  expect(inTime).toBe('1500,1500,1500')
  expect(after).toBe('1500,1500,1000')
})

it('takes none when RC_OVERRIDE_TIME is 0', async () => {
  const rig = new Rig()
  rig.sim.rcOverride.overrideTimeMs = 0
  rig.over.start()
  rig.over.set([N, N, 1500])
  await delay(150)
  const pulses = pulsesOf(rig, 3)
  rig.close()
  expect(pulses).toBe('1500,1500,1000')
})
