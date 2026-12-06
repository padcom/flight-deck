// The telemetry rate manager against simulated autopilots: rates set and honoured, a refused interval falling back to a
// data stream, and rates asked for again after a reboot or a silence.
import {
  Attitude, AttitudeTarget, type ByteStream, Heartbeat, MavDataStream, MavLinkConnection, MavLinkError, MavLinkProtocolV2,
  MavLinkRouter, MemoryStream, type Received, SysStatus, delay,
} from '@flight-deck/mavlink'
import { type RateResult, type RatesOptions, TelemetryRates } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot, defaultSimParams } from './simulator'

const FAST: RatesOptions = { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 5000 }
const VEHICLE = { system: 1, component: 1 }
const ATT = Attitude.MSG_ID

/**
 * A simulated vehicle on one end of a pipe, a ground station on the other with a manager, and a count of the ATTITUDE
 * and SYS_STATUS messages that arrive.
 */
class Rig {
  readonly sim: SimulatedAutopilot
  readonly gcs: MavLinkConnection
  readonly rates: TelemetryRates
  attitude = 0
  status = 0

  /**
   * Connects the two and starts them.
   *
   * @param tickMs the vehicle's tick
   * @param options the manager's options
   */
  constructor(tickMs: number, options: RatesOptions) {
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.gcs = new MavLinkConnection(gcsEnd)
    this.rates = new TelemetryRates(this.gcs, VEHICLE, options)
    this.gcs.on((r: Received) => {
      this.attitude += r.message instanceof Attitude ? 1 : 0
      this.status += r.message instanceof SysStatus ? 1 : 0
    })
    void this.gcs.run()
    this.sim.start(tickMs)
  }

  /** Starts counting again from zero. */
  clear(): void {
    this.attitude = 0
    this.status = 0
  }

  /** Stops it all. */
  close(): void {
    this.sim.stop()
    this.rates.stop()
    this.gcs.close()
  }
}

/**
 * A result, short.
 *
 * @param r the result
 * @returns method, ok and result
 */
function show(r: RateResult): string {
  return `${r.method} ${r.ok} ${r.result}`
}

/**
 * `ok` when `n` is from `low` to `high`, else what it was (so a failure shows the number).
 *
 * @param n the number
 * @param low the least
 * @param high the most
 * @returns "ok" or what is wrong
 */
function inRange(n: number, low: number, high: number): string {
  return n >= low && n <= high ? 'ok' : `${n} is not ${low} to ${high}`
}

/**
 * The interval (ms) the vehicle keeps for a message, -2 for none.
 *
 * @param sim the vehicle
 * @param id the message
 * @returns the interval
 */
function iv(sim: SimulatedAutopilot, id: number): number {
  return sim.intervals.get(id) ?? -2
}

/**
 * The rate the vehicle keeps for a stream, -1 for none.
 *
 * @param sim the vehicle
 * @param stream the stream
 * @returns the rate
 */
function streamRate(sim: SimulatedAutopilot, stream: number): number {
  return sim.streams.get(stream) ?? -1
}

/**
 * The intervals (µs) the manager holds.
 *
 * @param rates the manager
 * @returns them, joined with commas
 */
function heldUs(rates: TelemetryRates): string {
  return rates.held().map(h => h.intervalUs).join(',')
}

/**
 * ATTITUDE's interval on the vehicle (ms) and the intervals the manager holds (µs).
 *
 * @param rig the rig
 * @returns the two
 */
function state(rig: Rig): string {
  return `${iv(rig.sim, ATT)} ${heldUs(rig.rates)}`
}

/**
 * A vehicle by hand: a heartbeat, and an attitude that says how long it has been up.
 *
 * @param vehicle the vehicle's connection
 * @param upMs how long it has been up
 * @param heartbeatFirst whether the heartbeat goes first
 */
async function say(vehicle: MavLinkConnection, upMs: number, heartbeatFirst: boolean): Promise<void> {
  const h = new Heartbeat()
  const a = new Attitude()
  a.timeBootMs = upMs
  const [first, second] = heartbeatFirst ? [h, a] : [a, h]
  await vehicle.send(first)
  await vehicle.send(second)
}

/**
 * A ground station with a manager, and a vehicle by hand, on a pipe, both running.
 *
 * @param options the manager's options
 * @returns the three
 */
function byHand(options: RatesOptions): { gcs: MavLinkConnection, vehicle: MavLinkConnection, rates: TelemetryRates } {
  const [gcsEnd, vehicleEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  const vehicle = new MavLinkConnection(vehicleEnd, { protocol: new MavLinkProtocolV2(1, 1) })
  const rates = new TelemetryRates(gcs, VEHICLE, options)
  void gcs.run()
  void vehicle.run()

  return { gcs, vehicle, rates }
}

/** A stream whose first writes fail (a connection that hiccups), as many as `failures`. */
class Flaky implements ByteStream {
  failures = 0

  /**
   * A link.
   *
   * @param inner the end it is
   */
  constructor(readonly inner: ByteStream) {}

  /**
   * The next bytes.
   *
   * @returns them, or null at the end
   */
  read(): Promise<Uint8Array | null> {
    return this.inner.read()
  }

  /**
   * Writes, or fails to.
   *
   * @param bytes what to write
   */
  async write(bytes: Uint8Array): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1
      throw new Error('a hiccup')
    }
    await this.inner.write(bytes)
  }

  /** Ends the link. */
  close(): void {
    this.inner.close()
  }
}

/** A link that is down: nothing is read, and a write fails. */
class DeadStream implements ByteStream {
  /**
   * Nothing.
   *
   * @returns null
   */
  read(): Promise<Uint8Array | null> {
    return Promise.resolve(null)
  }

  /**
   * Fails.
   *
   * @returns a failure
   */
  write(): Promise<void> {
    return Promise.reject(new Error('the link is down'))
  }

  /** Nothing to close. */
  close(): void {
    // nothing
  }
}

/**
 * An ATTITUDE from `component` of system 1 that says it has been up for `upMs`, written straight to the stream.
 *
 * @param stream the vehicle's end
 * @param component the component
 * @param upMs how long it has been up
 */
async function attitudeFrom(stream: MemoryStream, component: number, upMs: number): Promise<void> {
  const a = new Attitude()
  a.timeBootMs = upMs
  await stream.write(new MavLinkProtocolV2(1, component).serialize(a, 0))
}

/**
 * What happens when `hz` is asked for: `set`, or the code of the error.
 *
 * @param rates the manager
 * @param hz the rate
 * @returns `set` or the code
 */
async function codeOf(rates: TelemetryRates, hz: number): Promise<string> {
  try {
    await rates.set(ATT, hz)

    return 'set'
  } catch (error) {
    return error instanceof MavLinkError ? error.code : String(error)
  }
}

/**
 * Whether `work` threw.
 *
 * @param work what to wait for
 * @returns true when it did
 */
async function fails(work: Promise<unknown>): Promise<boolean> {
  try {
    await work
  } catch {
    return true
  }

  return false
}

it('sets a rate with SET_MESSAGE_INTERVAL, and the vehicle keeps it', async () => {
  const rig = new Rig(250, FAST)
  await delay(350)
  rig.clear()
  await delay(500)
  // At the tick, 250 ms: about 2 of each in 500 ms.
  expect(inRange(rig.attitude, 0, 4)).toBe('ok')
  const r = await rig.rates.set(ATT, 20.0)
  expect(show(r)).toBe('interval true 0')
  rig.clear()
  await delay(500)
  // ATTITUDE at 20 Hz: about 10 in 500 ms. SYS_STATUS, which was not asked for, is still at the tick.
  expect(inRange(rig.attitude, 4, 16)).toBe('ok')
  expect(inRange(rig.status, 0, 4)).toBe('ok')
  const held = rig.rates.held()
  expect(held.map(h => `${h.messageId} ${h.intervalUs} ${h.method}`).join(',')).toBe('30 50000 interval')
  expect(iv(rig.sim, ATT)).toBe(50)
  rig.close()
})

it('switches a message off, and back to the vehicle\'s own rate', async () => {
  const rig = new Rig(50, FAST)
  await delay(150)
  const r = await rig.rates.off(ATT)
  expect(show(r)).toBe('interval true 0')
  rig.clear()
  await delay(300)
  expect(`${rig.attitude} ${rig.status >= 3}`).toBe('0 true')
  expect(heldUs(rig.rates)).toBe('-1')
  // Back to the vehicle's own rate, and no longer held.
  const back = await rig.rates.reset(ATT)
  expect(show(back)).toBe('interval true 0')
  rig.clear()
  await delay(300)
  expect(rig.attitude >= 3).toBe(true)
  expect(rig.rates.held().length).toBe(0)
  rig.close()
})

it('falls back to a data stream when the interval is refused', async () => {
  const rig = new Rig(200, FAST)
  rig.sim.rejectIntervals = true
  await delay(50)
  const r = await rig.rates.set(ATT, 20.0)
  // The vehicle said UNSUPPORTED (3); the rate was asked for through ATTITUDE's stream, EXTRA1, instead.
  expect(show(r)).toBe('stream true 3')
  expect(`${streamRate(rig.sim, MavDataStream.EXTRA1)} ${iv(rig.sim, ATT)}`).toBe('20 50')
  rig.clear()
  await delay(400)
  expect(inRange(rig.attitude, 3, 13)).toBe('ok')
  expect(rig.rates.held().map(h => `${h.messageId} ${h.method}`).join(',')).toBe('30 stream')
  rig.close()
})

it('falls back to a data stream when nothing answers', async () => {
  const rig = new Rig(200, FAST)
  rig.sim.down = true
  const r = await rig.rates.set(ATT, 10.0)
  // No acknowledgement at all: the stream is asked for, and the result says so (-1).
  expect(show(r)).toBe('stream true -1')
  rig.close()
})

it('says so when a message has no stream to fall back to', async () => {
  const rig = new Rig(200, FAST)
  rig.sim.rejectIntervals = true
  // STATUSTEXT (253) is in no stream.
  const r = await rig.rates.set(253, 1.0)
  expect(show(r)).toBe('none false 3')
  expect(rig.rates.held().map(h => h.method).join(',')).toBe('none')
  rig.close()
})

it('asks for the highest rate of the messages in a stream', async () => {
  const rig = new Rig(200, FAST)
  rig.sim.rejectIntervals = true
  // SYS_STATUS and GPS_RAW_INT are both in EXTENDED_STATUS: one rate for the group, the highest asked.
  await rig.rates.set(SysStatus.MSG_ID, 2.0)
  expect(streamRate(rig.sim, MavDataStream.EXTENDED_STATUS)).toBe(2)
  await rig.rates.set(24, 5.0)
  expect(streamRate(rig.sim, MavDataStream.EXTENDED_STATUS)).toBe(5)
  // GPS_RAW_INT off: the group drops back to what SYS_STATUS needs.
  await rig.rates.off(24)
  expect(streamRate(rig.sim, MavDataStream.EXTENDED_STATUS)).toBe(2)
  // Everything in it off: the stream is stopped.
  await rig.rates.off(SysStatus.MSG_ID)
  expect(streamRate(rig.sim, MavDataStream.EXTENDED_STATUS)).toBe(0)
  rig.close()
})

it('asks again after the vehicle reboots', async () => {
  const rig = new Rig(250, FAST)
  const again: string[] = []
  rig.rates.onReapplied((results: RateResult[]) => {
    again.push(results.map(r => show(r)).join(';'))
  })
  await rig.rates.set(ATT, 20.0)
  await delay(600)
  expect(iv(rig.sim, ATT)).toBe(50)
  // The vehicle restarts: it forgets the rate, and its clock starts again.
  rig.sim.reboot()
  expect(rig.sim.intervals.has(ATT)).toBe(false)
  await delay(700)
  expect(`${rig.rates.rebootCount()} ${iv(rig.sim, ATT)} ${again.join('|')}`).toBe('1 50 interval true 0')
  // And the rate is back: ATTITUDE at 20 Hz again, not at the tick.
  rig.clear()
  await delay(500)
  expect(inRange(rig.attitude, 3, 16)).toBe('ok')
  rig.close()
})

it('asks again after a silence', async () => {
  const rig = new Rig(50, { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 300 })
  await rig.rates.set(ATT, 50.0)
  await delay(150)
  // The link is quiet for 700 ms but the vehicle does not restart (it keeps its rate): the manager cannot tell, so it
  // asks again, which does no harm.
  rig.sim.down = true
  await delay(700)
  rig.sim.down = false
  await delay(500)
  expect(`${rig.rates.rebootCount()} ${iv(rig.sim, ATT)}`).toBe('1 20')
  rig.close()
})

it('counts a reboot that goes quiet once', async () => {
  const rig = new Rig(50, { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 300 })
  await rig.rates.set(ATT, 50.0)
  await delay(150)
  rig.sim.reboot(700)
  await delay(1300)
  // Quiet and restarted at once is one reboot, not two, and the rate is back.
  expect(`${rig.rates.rebootCount()} ${iv(rig.sim, ATT)}`).toBe('1 20')
  rig.close()
})

it('sees a restart that keeps the link up and the heartbeats going', async () => {
  // An ArduPilot on a link sends only heartbeats until it is asked, and forgets what it was asked when it restarts: the
  // link stays up, the heartbeats go on, and nothing carries the time since boot.
  const rig = new Rig(100, { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 5000, watchMs: 100 })
  rig.sim.streaming = false
  await rig.rates.set(ATT, 20.0)
  expect(iv(rig.sim, ATT)).toBe(50)
  await delay(600)
  rig.sim.reboot()
  expect(rig.sim.intervals.has(ATT)).toBe(false)
  await delay(900)
  expect(`${rig.rates.rebootCount()} ${iv(rig.sim, ATT)} ${rig.sim.systemTimeRequests > 3}`).toBe('1 50 true')
  rig.close()
})

it('does not see it with the watcher off', async () => {
  // The same, with the watcher off: nothing says the vehicle restarted. (It is what the watcher is for.)
  const rig = new Rig(100, { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 5000, watchMs: 0 })
  rig.sim.streaming = false
  await rig.rates.set(ATT, 20.0)
  await delay(600)
  rig.sim.reboot()
  await delay(900)
  expect(`${rig.rates.rebootCount()} ${rig.sim.intervals.has(ATT)} ${rig.sim.systemTimeRequests}`).toBe('0 false 0')
  rig.close()
})

it('watches only while it holds a rate', async () => {
  const rig = new Rig(100, { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 5000, watchMs: 100 })
  await delay(450)
  expect(rig.sim.systemTimeRequests).toBe(0)
  await rig.rates.set(ATT, 20.0)
  await delay(450)
  expect(rig.sim.systemTimeRequests >= 3).toBe(true)
  // Nothing held any more: no more questions (one that was on its way may still arrive).
  await rig.rates.reset(ATT)
  await delay(150)
  const settled = rig.sim.systemTimeRequests
  await delay(450)
  expect(rig.sim.systemTimeRequests - settled <= 1).toBe(true)
  // And again after being stopped.
  await rig.rates.set(ATT, 20.0)
  await delay(250)
  rig.rates.stop()
  await delay(150)
  const stopped = rig.sim.systemTimeRequests
  await delay(450)
  expect(rig.sim.systemTimeRequests - stopped <= 1).toBe(true)
  rig.close()
})

it('asks again of a restarted vehicle that came back on a new link', async () => {
  // The vehicle's link drops and a vehicle that has just restarted answers on a new one, on the same router and the same
  // connection (what happens when a SITL is restarted and the application connects again).
  const [firstGcs, firstSim] = MemoryStream.pair()
  const router = new MavLinkRouter({ keepOpen: true })
  router.addLink(firstGcs)
  const before = new SimulatedAutopilot(firstSim)
  const gcs = new MavLinkConnection(router)
  const rates = new TelemetryRates(gcs, VEHICLE, { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 400 })
  void gcs.run()
  before.start(100)
  await delay(100)
  await rates.set(ATT, 20.0)
  expect(iv(before, ATT)).toBe(50)
  before.stop()
  await delay(800)
  const [secondGcs, secondSim] = MemoryStream.pair()
  router.addLink(secondGcs)
  const after = new SimulatedAutopilot(secondSim)
  after.start(100)
  await delay(1000)
  // The new vehicle knows nothing of the old one's rates; the manager told it.
  expect(`${rates.rebootCount()} ${iv(after, ATT)}`).toBe('1 50')
  after.stop()
  rates.stop()
  gcs.close()
})

it('counts a return once, whichever message comes first', async () => {
  // (silenceMs is wide against the short gaps below, so that a busy machine, which stretches a 20 ms wait, does not make
  // a silence of one)
  const { gcs, vehicle, rates } = byHand({ timeoutMs: 20, retries: 0, settleMs: 10, silenceMs: 300 })
  await say(vehicle, 5000, true)
  await delay(20)
  expect(rates.rebootCount()).toBe(0)
  // Silent for longer than silenceMs, then back with a clock that starts again: the heartbeat first, which has no boot
  // time, and then the attitude, which has. One return, not two.
  await delay(400)
  await say(vehicle, 30, true)
  await delay(50)
  expect(rates.rebootCount()).toBe(1)
  // And the other way round.
  await delay(400)
  await say(vehicle, 20, false)
  await delay(50)
  expect(rates.rebootCount()).toBe(2)
  // A restart with no silence is still seen, from the clock alone (the gaps here are under silenceMs).
  await say(vehicle, 5000, true)
  await delay(20)
  expect(rates.rebootCount()).toBe(2)
  await say(vehicle, 10, true)
  await delay(30)
  expect(rates.rebootCount()).toBe(3)
  rates.stop()
  gcs.close()
})

it('takes one request at a time, so one refused beside one accepted is not taken for accepted', async () => {
  const rig = new Rig(250, FAST)
  // Both at once. A COMMAND_ACK names the command and not the request, so side by side the first acknowledgement
  // (ATTITUDE, accepted) would settle both. VFR_HUD is not something the vehicle can do: it must be told so.
  const attitude = rig.rates.set(ATT, 20.0)
  const hud = rig.rates.set(74, 5.0)
  const a = await attitude
  const b = await hud
  expect(`${show(a)} | ${show(b)}`).toBe('interval true 0 | stream true 3')
  expect(rig.rates.held().map(h => `${h.messageId} ${h.method}`).join(',')).toBe('30 interval,74 stream')
  rig.close()
})

it('goes through the rates once more when the vehicle restarts during a pass', async () => {
  // A vehicle that never answers a command, so each pass takes its timeout (100 ms): time for it to restart again.
  const { gcs, vehicle, rates } = byHand({ timeoutMs: 100, retries: 0, settleMs: 10, silenceMs: 5000 })
  let passes = 0
  rates.onReapplied(() => {
    passes += 1
  })
  await rates.set(ATT, 20.0)
  await say(vehicle, 5000, true)
  await delay(20)
  await say(vehicle, 10, true)
  // The first pass has begun (10 ms for the vehicle to settle) and is waiting for an answer that never comes.
  await delay(50)
  await say(vehicle, 6000, true)
  await delay(10)
  await say(vehicle, 20, true)
  await delay(700)
  expect(`${rates.rebootCount()} ${passes}`).toBe('2 2')
  rates.stop()
  gcs.close()
})

it('asks the other rates, and again, when one request fails after a reboot', async () => {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const flaky = new Flaky(gcsEnd)
  const sim = new SimulatedAutopilot(simEnd)
  const gcs = new MavLinkConnection(flaky)
  const rates = new TelemetryRates(gcs, VEHICLE, { timeoutMs: 100, retries: 1, settleMs: 30, silenceMs: 5000 })
  const passes: string[] = []
  rates.onReapplied((results: RateResult[]) => {
    passes.push(results.map(r => `${r.method} ${r.ok}`).join(';'))
  })
  void gcs.run()
  sim.start(250)
  await rates.set(ATT, 20.0)
  await rates.set(SysStatus.MSG_ID, 2.0)
  await delay(300)
  // The connection fails on the first request after the reboot: that one is reported, the other is still asked for, and
  // the pass is run again.
  flaky.failures = 1
  sim.reboot()
  await delay(1500)
  expect(passes.join(' | ')).toBe('none false;interval true | interval true;interval true')
  expect(`${iv(sim, ATT)} ${iv(sim, SysStatus.MSG_ID)}`).toBe('50 500')
  sim.stop()
  rates.stop()
  gcs.close()
})

it('does not ask again after being stopped, and does not undo a successor', async () => {
  const rig = new Rig(250, { timeoutMs: 100, retries: 1, settleMs: 600, silenceMs: 5000 })
  await rig.rates.set(ATT, 20.0)
  await delay(300)
  rig.sim.reboot()
  await delay(450)
  // The reboot has been seen and the rates are due again in a while; the manager is stopped before that.
  expect(rig.rates.rebootCount()).toBe(1)
  rig.rates.stop()
  // A new manager takes over and asks for something else. The old one must not come back and undo it.
  const successor = new TelemetryRates(rig.gcs, VEHICLE, FAST)
  await successor.set(ATT, 5.0)
  await delay(900)
  expect(`${iv(rig.sim, ATT)} ${(await rig.rates.reapply()).length}`).toBe('200 0')
  successor.stop()
  rig.close()
})

it('keeps a clock per component', async () => {
  const [gcsEnd, vehicleEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  // The whole system is looked after (component 0): its autopilot and a companion computer have clocks that started at
  // different times, and neither has rebooted.
  const rates = new TelemetryRates(gcs, { system: 1, component: 0 }, FAST)
  void gcs.run()

  for (let i = 0; i < 4; i++) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await attitudeFrom(vehicleEnd, 1, 50_000 + i * 20)
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await attitudeFrom(vehicleEnd, 100, 10_000 + i * 20)
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await delay(20)
  }
  expect(rates.rebootCount()).toBe(0)
  // One of them does restart.
  await attitudeFrom(vehicleEnd, 100, 5)
  await delay(20)
  expect(rates.rebootCount()).toBe(1)
  rates.stop()
  gcs.close()
})

it('stops watching when stopped', async () => {
  const rig = new Rig(100, FAST)
  await rig.rates.set(ATT, 50.0)
  await delay(200)
  rig.rates.stop()
  rig.sim.reboot()
  await delay(400)
  expect(`${rig.rates.rebootCount()} ${rig.sim.intervals.has(ATT)}`).toBe('0 false')
  rig.close()
})

it('puts back what was held when a borrowed rate is released, once', async () => {
  const rig = new Rig(250, FAST)
  await delay(50)
  await rig.rates.set(ATT, 4.0)
  const lease = await rig.rates.borrow(ATT, 25.0)
  expect(show(lease.result)).toBe('interval true 0')
  expect(state(rig)).toBe('40 40000')
  expect(await lease.release()).toBe(true)
  // what was held is back, on the vehicle and in the manager (so it is also what is asked for again after a reboot)
  expect(state(rig)).toBe('250 250000')
  // once: a second release asks for nothing
  expect(await lease.release()).toBe(false)
  rig.close()
})

it('gives back to the vehicle a message that nothing was held for, and the scripted desired rate comes', async () => {
  const rig = new Rig(250, FAST)
  rig.sim.rateScript = true
  await delay(50)
  const seen = { count: 0, top: 0.0 }
  rig.gcs.on((r: Received) => {
    const m = r.message
    if (m instanceof AttitudeTarget) {
      seen.count += 1
      seen.top = Math.max(seen.top, m.bodyRollRate)
    }
  })
  const lease = await rig.rates.borrow(AttitudeTarget.MSG_ID, 50.0)
  expect(`${iv(rig.sim, AttitudeTarget.MSG_ID)} ${rig.rates.held().length}`).toBe('20 1')
  await delay(2600)
  // ATTITUDE_TARGET comes at 50 Hz, and the scripted desired rate has stepped up (after the first 2 s): 1 rad/s
  expect(seen.count > 50).toBe(true)
  expect(seen.top).toBe(1.0)
  expect(await lease.release()).toBe(true)
  // nothing was held before, so nothing is held now, and the vehicle's own rate is asked for (its interval is gone)
  expect(`${rig.sim.intervals.has(AttitudeTarget.MSG_ID)} ${rig.rates.held().length}`).toBe('false 0')
  const before = seen.count
  await delay(300)
  expect(seen.count).toBe(before)
  rig.close()
})

it('puts back the original when overlapping leases are released, in either order', async () => {
  const rig = new Rig(250, FAST)
  await delay(50)
  await rig.rates.set(ATT, 4.0)
  // A (25 Hz) then B (50 Hz): the fastest is asked for, while both are out
  const a = await rig.rates.borrow(ATT, 25.0)
  const b = await rig.rates.borrow(ATT, 50.0)
  expect(state(rig)).toBe('20 20000')
  // A first: B is still shown, so the vehicle stays at B's rate
  expect(await a.release()).toBe(true)
  expect(state(rig)).toBe('20 20000')
  // B last: the original 4 Hz is back, and nothing is left at 25
  expect(await b.release()).toBe(true)
  expect(state(rig)).toBe('250 250000')
  // the other order
  const c = await rig.rates.borrow(ATT, 25.0)
  const d = await rig.rates.borrow(ATT, 50.0)
  expect(await d.release()).toBe(true)
  expect(state(rig)).toBe('40 40000')
  expect(await c.release()).toBe(true)
  expect(state(rig)).toBe('250 250000')
  rig.close()
})

it('keeps a change of the rate made during a lease, and gives that back', async () => {
  const rig = new Rig(250, FAST)
  await delay(50)
  await rig.rates.set(ATT, 4.0)
  const lease = await rig.rates.borrow(ATT, 25.0)
  // someone else sets 10 Hz meanwhile: the lease is still the fastest, and 10 Hz is what is given back
  await rig.rates.set(ATT, 10.0)
  expect(state(rig)).toBe('40 40000')
  expect(await lease.release()).toBe(true)
  expect(state(rig)).toBe('100 100000')
  rig.close()
})

it('gives the vehicle its own rate after a lease that a reset came in during', async () => {
  const rig = new Rig(250, FAST)
  await delay(50)
  await rig.rates.set(ATT, 4.0)
  const lease = await rig.rates.borrow(ATT, 25.0)
  await rig.rates.reset(ATT)
  // the lease is still out: the vehicle stays at its rate, and it is still held (asked for again after a reboot)
  expect(state(rig)).toBe('40 40000')
  expect(await lease.release()).toBe(true)
  // not 4 Hz back: the reset was asked for, so the vehicle's own rate it is, and nothing is held
  expect(`${rig.sim.intervals.has(ATT)} ${rig.rates.held().length}`).toBe('false 0')
  rig.close()
})

it('does not put an old rate back over a newer one on a second release', async () => {
  const rig = new Rig(250, FAST)
  await delay(50)
  await rig.rates.set(ATT, 4.0)
  const lease = await rig.rates.borrow(ATT, 25.0)
  expect(await lease.release()).toBe(true)
  await rig.rates.set(ATT, 10.0)
  // the second release must not put the 4 Hz of before the borrow back over the 10 Hz that was set since
  expect(await lease.release()).toBe(false)
  expect(state(rig)).toBe('100 100000')
  rig.close()
})

it('never slows a base that is faster than the lease, raises one that is slower, and an off base limits nothing', async () => {
  const rig = new Rig(250, FAST)
  await delay(50)
  await rig.rates.set(ATT, 50.0)
  // a lease asks for 25 Hz: the base is faster, and stays (a lease raises, it does not slow)
  const slow = await rig.rates.borrow(ATT, 25.0)
  expect(state(rig)).toBe('20 20000')
  expect(await slow.release()).toBe(true)
  expect(state(rig)).toBe('20 20000')
  // a base that is slower is raised, and given back; and a base that is off limits nothing
  await rig.rates.set(ATT, 4.0)
  const fast = await rig.rates.borrow(ATT, 25.0)
  expect(state(rig)).toBe('40 40000')
  expect(await fast.release()).toBe(true)
  await rig.rates.off(ATT)
  const over = await rig.rates.borrow(ATT, 25.0)
  expect(heldUs(rig.rates)).toBe('40000')
  expect(await over.release()).toBe(true)
  expect(heldUs(rig.rates)).toBe('-1')
  rig.close()
})

it('holds nothing after a borrow that failed', async () => {
  const gcs = new MavLinkConnection(new DeadStream())
  const rates = new TelemetryRates(gcs, VEHICLE, FAST)
  // the request fails (the link is down): the lease is not kept
  expect(await fails(rates.borrow(ATT, 25.0))).toBe(true)
  // nothing is held, nothing is watched, and so nothing would be asked for again after a reboot
  expect(`${rates.held().length} ${rates.watching()}`).toBe('0 false')
  // with a base held, the failed borrow leaves the base alone
  expect(await fails(rates.set(ATT, 4.0))).toBe(true)
  expect(heldUs(rates)).toBe('250000')
  expect(await fails(rates.borrow(ATT, 25.0))).toBe(true)
  expect(heldUs(rates)).toBe('250000')
  rates.stop()
  gcs.close()
})

it('does not throw when the release finds the vehicle gone', async () => {
  const rig = new Rig(250, FAST)
  await delay(50)
  const lease = await rig.rates.borrow(ATT, 25.0)
  rig.sim.down = true
  // the vehicle does not answer: the release says it did not put the rate back, and does not throw
  expect(await lease.release()).toBe(false)
  rig.close()
})

it('has the scripted actual roll rate in ATTITUDE', async () => {
  const rig = new Rig(250, FAST)
  rig.sim.rateScript = true
  await delay(50)
  const seen = { top: 0.0 }
  rig.gcs.on((r: Received) => {
    const m = r.message
    if (m instanceof Attitude) {
      seen.top = Math.max(seen.top, m.rollspeed)
    }
  })
  const lease = await rig.rates.borrow(ATT, 50.0)
  await delay(2900)
  // the actual rate rose after the step at 2 s, and overshot it
  expect(seen.top > 1.0).toBe(true)
  expect(seen.top < 1.2).toBe(true)
  await lease.release()
  rig.close()
})

it('refuses rates that make no sense', async () => {
  const rig = new Rig(200, FAST)
  const results = [await codeOf(rig.rates, 0.0), await codeOf(rig.rates, -5.0), await codeOf(rig.rates, 5000.0)]
  results.push(await codeOf(rig.rates, Number.NaN))
  expect(results.join(' ')).toBe('INVALID_RATE INVALID_RATE INVALID_RATE INVALID_RATE')
  expect(rig.rates.held().length).toBe(0)
  rig.close()
})

/** Two vehicles on a router, and a ground station with a manager for each. */
interface TwoVehicles {
  simA: SimulatedAutopilot
  simB: SimulatedAutopilot
  gcs: MavLinkConnection
  ratesA: TelemetryRates
  ratesB: TelemetryRates
  from: number[]
}

/**
 * Two simulated vehicles (systems 1 and 2) on a router, a ground station on it with a manager for each, and a count of
 * the ATTITUDE messages from each.
 *
 * @returns them all
 */
function twoVehicles(): TwoVehicles {
  const [aGcs, aSim] = MemoryStream.pair()
  const [bGcs, bSim] = MemoryStream.pair()
  const router = new MavLinkRouter()
  router.addLink(aGcs)
  router.addLink(bGcs)
  const simA = new SimulatedAutopilot(aSim, defaultSimParams(), 1, 1)
  const simB = new SimulatedAutopilot(bSim, defaultSimParams(), 2, 1)
  const gcs = new MavLinkConnection(router)
  const ratesA = new TelemetryRates(gcs, VEHICLE, FAST)
  const ratesB = new TelemetryRates(gcs, { system: 2, component: 1 }, FAST)
  const from = [0, 0, 0]
  gcs.on((r: Received) => {
    from[r.packet.header.sysid]! += r.message instanceof Attitude ? 1 : 0
  })
  void gcs.run()

  return { simA, simB, gcs, ratesA, ratesB, from }
}

it('looks after each vehicle on a router', async () => {
  const { simA, simB, gcs, ratesA, ratesB, from } = twoVehicles()
  simA.start(200)
  simB.start(200)
  await delay(100)
  // Each manager talks to its own vehicle and to nobody else.
  await ratesA.set(ATT, 20.0)
  await ratesB.set(ATT, 2.0)
  expect(`${iv(simA, ATT)} ${iv(simB, ATT)}`).toBe('50 500')
  from.fill(0)
  await delay(1000)
  // Vehicle 1 at 20 Hz (about 20 in a second), vehicle 2 at 2 Hz (about 2, where its tick would give 5).
  expect(inRange(from[1]!, 8, 32)).toBe('ok')
  expect(inRange(from[2]!, 0, 4)).toBe('ok')
  // Only the vehicle that restarted is asked again.
  simA.reboot()
  await delay(700)
  expect(`${ratesA.rebootCount()} ${ratesB.rebootCount()} ${iv(simA, ATT)}`).toBe('1 0 50')
  simA.stop()
  simB.stop()
  ratesA.stop()
  ratesB.stop()
  gcs.close()
})
