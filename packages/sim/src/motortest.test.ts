// The motor test (motortest.ts) and SERVO_OUTPUT_RAW (servooutputs.ts) against the simulated vehicle.
import { expect, it } from 'vitest'
import {
  CommandLong, MavCmd, MavLinkConnection, MavLinkError, MavResult, MemoryStream, ServoOutputRaw, delay, type Received,
} from '@flight-deck/mavlink'
import {
  HOLD_TEST_SECONDS, MAX_TEST_SECONDS, MAX_TEST_THROTTLE, MotorTest, SERVO_OUTPUTS, ServoMonitor, servoReadingOf,
} from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

/** A ground station and a vehicle that is landed and disarmed (the first ticks: it arms itself after 3, a second each here). */
class Rig {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station's connection. */
  readonly gcs: MavLinkConnection
  /** The motor test. */
  readonly test: MotorTest
  /** What the vehicle was sent: the commands of DO_MOTOR_TEST, as "motor throttle timeout" in order. */
  readonly sent: string[] = []

  /**
   * A rig, running.
   *
   * @param timeoutMs how long the test waits for an ack
   */
  constructor(timeoutMs = 150) {
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.gcs = new MavLinkConnection(gcsEnd)
    this.test = new MotorTest(this.gcs, { system: 1, component: 1 }, { timeoutMs })
    this.sim.conn.on((r: Received) => {
      const m = r.message
      if (m instanceof CommandLong && m.command === MavCmd.DO_MOTOR_TEST) {
        this.sent.push(`${m.param1} ${m.param3} ${m.param4}`)
      }
    })
    void this.gcs.run()
    this.sim.start(1000)
  }

  /** Stops both ends. */
  close(): void {
    this.sim.stop()
    this.gcs.close()
  }
}

/** A test the helper is asked for. */
interface Try {
  /** The motor. */
  motor: number
  /** The throttle (%). */
  throttle: number
  /** How long. */
  seconds: number
}

/**
 * Whether a start is refused as an invalid value.
 *
 * @param rig the rig
 * @param t the test
 * @returns true when it is
 */
async function refusedAsInvalid(rig: Rig, t: Try): Promise<boolean> {
  try {
    await rig.test.start(t.motor, t.throttle, t.seconds)

    return false
  } catch (error) {
    return error instanceof MavLinkError && error.code === 'INVALID_VALUE'
  }
}

it('sends one short test of one motor', async () => {
  const rig = new Rig()
  const result = await rig.test.start(2, 10, 1.5)
  rig.close()
  expect(result).toBe(MavResult.ACCEPTED)
  expect(rig.sent.join(';')).toBe('2 10 1.5')
  expect(rig.sim.motors.starts).toBe(1)
  expect(rig.sim.motors.lastMotor).toBe(2)
})

it('refuses a motor, a throttle or a time outside the limits, and sends nothing', async () => {
  const rig = new Rig()
  let refused = 0
  const tries: Try[] = [
    { motor: 0, throttle: 10, seconds: 1 },
    { motor: 13, throttle: 10, seconds: 1 },
    { motor: 1, throttle: 0, seconds: 1 },
    { motor: 1, throttle: MAX_TEST_THROTTLE + 1, seconds: 1 },
    { motor: 1, throttle: 10, seconds: 0 },
    { motor: 1, throttle: 10, seconds: -1 },
    { motor: 1, throttle: 10, seconds: MAX_TEST_SECONDS + 0.001 },
    { motor: 1, throttle: 10, seconds: 600 },
    { motor: 1, throttle: 10, seconds: Number.NaN },
  ]
  for (const t of tries) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    refused += await refusedAsInvalid(rig, t) ? 1 : 0
  }
  const limit = await rig.test.start(1, MAX_TEST_THROTTLE, MAX_TEST_SECONDS)
  rig.close()
  expect(refused).toBe(tries.length)
  // only the one test inside the limits was sent, and the vehicle was never asked for more than 2 s
  expect(rig.sent.length).toBe(1)
  expect(limit).toBe(MavResult.ACCEPTED)
  expect(rig.sim.motors.maxSeconds).toBe(2)
})

it('stops the motor at once with a timeout of 0, naming the motor under test', async () => {
  const rig = new Rig()
  await rig.test.start(3, 15, 2)
  expect(rig.sim.motors.running()).toBe(true)
  const stopped = await rig.test.stop()
  rig.close()
  expect(stopped).toBe(MavResult.ACCEPTED)
  expect(rig.sim.motors.running()).toBe(false)
  expect(rig.sim.motors.stops).toBe(1)
  // the stop names the motor under test and has a timeout of 0
  expect(rig.sent[1]).toBe('3 0 0')
})

it('is held by sending the same short test again, and stops on release', async () => {
  const rig = new Rig()
  const release = new AbortController()
  const held = rig.test.hold(4, 12, release.signal, 100)
  await delay(650)
  expect(rig.sim.motors.running()).toBe(true)
  release.abort()
  const result = await held
  rig.close()
  expect(result.why).toBe('')
  expect(result.starts >= 3).toBe(true)
  expect(result.first).toBe(MavResult.ACCEPTED)
  expect(result.stopped).toBe(true)
  expect(rig.sim.motors.running()).toBe(false)
  expect(rig.sim.motors.stops).toBe(1)
  // every test was the short one, and the longest the vehicle was ever asked for is that
  expect(rig.sim.motors.maxSeconds).toBe(HOLD_TEST_SECONDS)
  expect(rig.sim.motors.maxThrottle).toBe(12)
})

it('leaves a vehicle that hears nothing more to stop the motor by itself within the test\'s time', async () => {
  const rig = new Rig()
  await rig.test.start(1, 10, 0.2)
  expect(rig.sim.motors.running()).toBe(true)
  await delay(300)
  rig.close()
  // no stop was sent: the test ran out by itself
  expect(rig.sim.motors.running()).toBe(false)
  expect(rig.sim.motors.stops).toBe(0)
})

it('reports a start the vehicle refuses, and sends the stop anyway', async () => {
  const rig = new Rig()
  rig.sim.motors.landed = false
  const release = new AbortController()
  const result = await rig.test.hold(1, 10, release.signal, 100)
  rig.close()
  expect(result.why).toBe('refused')
  expect(result.first).toBe(MavResult.FAILED)
  expect(result.starts).toBe(0)
  // the stop is sent anyway (and refused too: the vehicle is not landed; there is nothing running)
  expect(rig.sent.length).toBe(2)
  expect(rig.sent[1]).toBe('1 0 0')
})

it('sends the stop when a start is not acknowledged', async () => {
  const rig = new Rig(80)
  // the vehicle carries out the start and the ack is lost
  rig.sim.motors.swallowAcks = 1
  const release = new AbortController()
  const result = await rig.test.hold(2, 10, release.signal, 100)
  rig.close()
  expect(result.why).toBe('unacknowledged')
  expect(result.first).toBe(-1)
  expect(result.stopped).toBe(true)
  expect(rig.sim.motors.starts).toBe(1)
  // the start may still be acknowledged: the stop is sent once more, so that an ack after it is the stop's
  expect(rig.sim.motors.stops).toBe(2)
  expect(rig.sim.motors.running()).toBe(false)
})

it('sends a stop that is not acknowledged again', async () => {
  const rig = new Rig(80)
  await rig.test.start(1, 10, 1)
  rig.sim.motors.swallowAcks = 2
  const result = await rig.test.stop()
  rig.close()
  expect(result).toBe(MavResult.ACCEPTED)
  // the first two stops were not acknowledged: the third was
  expect(rig.sim.motors.stops).toBe(3)
  expect(rig.sim.motors.running()).toBe(false)
})

it('says when no stop was acknowledged, after sending it three times', async () => {
  const rig = new Rig(60)
  const release = new AbortController()
  const held = rig.test.hold(1, 10, release.signal, 100)
  await delay(150)
  rig.sim.motors.swallowAcks = 100
  release.abort()
  const result = await held
  rig.close()
  expect(result.stopped).toBe(false)
  // the stop was sent three times (the first and twice again) though nobody answered
  expect(rig.sim.motors.stops >= 3).toBe(true)
})

it('sends the stop on release without waiting for the ack of a start', async () => {
  const rig = new Rig(1000)
  rig.sim.motors.swallowAcks = 1
  const release = new AbortController()
  const held = rig.test.hold(1, 10, release.signal, 100)
  await delay(50)
  const before = rig.sim.motors.stops
  release.abort()
  const result = await held
  rig.close()
  expect(before).toBe(0)
  // the start was never acknowledged (1 s), but the release did not wait for that second: the stop went out at once, and
  // (the start's ack could still come) once more
  expect(result.stopped).toBe(true)
  expect(rig.sim.motors.stops).toBe(2)
})

it('does not take a start\'s late ack for the ack of the stop', async () => {
  const rig = new Rig(1000)
  // the start is acknowledged 200 ms after it was sent ...
  rig.sim.motors.delayNextAckMs = 200
  const release = new AbortController()
  const held = rig.test.hold(1, 10, release.signal, 100)
  await delay(40)
  // ... and no stop is ever acknowledged
  rig.sim.motors.swallowAcks = 100
  release.abort()
  const result = await held
  rig.close()
  // the start's ack came during the stop, and was not taken for the stop's: the stop was sent again, and never confirmed
  expect(result.stopped).toBe(false)
  expect(rig.sim.motors.stops >= 2).toBe(true)
})

/**
 * How many tests a hold sends in a while.
 *
 * @param repeatMs the repeat time asked for
 * @param ms how long it is held
 * @returns the number of tests started
 */
async function startsIn(repeatMs: number, ms: number): Promise<number> {
  const rig = new Rig()
  const release = new AbortController()
  const held = rig.test.hold(1, 10, release.signal, repeatMs)
  await delay(ms)
  release.abort()
  const result = await held
  rig.close()

  return result.starts
}

it('holds the repeat time to 100 ms .. 1 s', async () => {
  // 5 ms is held to 100: in 700 ms there are a handful of tests (each wait is a few 20 ms steps), not the 30 of a repeat
  // of 5 ms
  const fast = await startsIn(5, 700)
  expect(fast >= 3).toBe(true)
  expect(fast <= 9).toBe(true)
  // 60 s is held to 1 s: a test of 1.5 s is still running when the next is sent (a repeat of 60 s would have sent one)
  expect(await startsIn(60_000, 2300) >= 2).toBe(true)
})

it(
  'shows the vehicle\'s refusal when it is not landed as its answer; an armed vehicle accepts, as ArduPilot\'s',
  async () => {
    const rig = new Rig()
    rig.sim.motors.landed = false
    const notLanded = await rig.test.start(1, 10, 1)
    rig.sim.motors.landed = true
    rig.sim.ticks = 5
    // as ArduPilot does: an armed vehicle ACCEPTS the test (the caller must not ask)
    const armed = await rig.test.start(1, 10, 1)
    rig.sim.motors.refuseWhileArmed = true
    const refused = await rig.test.start(1, 10, 1)
    rig.close()
    expect(notLanded).toBe(MavResult.FAILED)
    expect(armed).toBe(MavResult.ACCEPTED)
    expect(refused).toBe(MavResult.FAILED)
    expect(rig.sim.motors.starts).toBe(1)
  },
)

it('wraps its time at 32 bits instead of stopping the program', async () => {
  const rig = new Rig()
  const monitor = new ServoMonitor(rig.gcs, { system: 1, component: 1 })
  // booted 80 minutes ago: 4.8e9 µs does not fit 32 bits (the vehicle's own time wraps, and a cast of it would stop the
  // program)
  rig.sim.bootedAt = Date.now() - 4_800_000
  rig.sim.sendServo()
  await delay(40)
  rig.close()
  monitor.stop()
  expect(monitor.count).toBe(1)
  const usec = monitor.ports[0]?.timeUsec ?? 0
  // 4 800 000 000 - 2^32 = 505 032 704 (and the test's few milliseconds)
  expect(usec >= 505_000_000 && usec < 507_000_000).toBe(true)
})

it('is read as the pulses of the 16 outputs of a port, 0 where not used', () => {
  const m = new ServoOutputRaw()
  m.timeUsec = 4200000
  m.port = 1
  m.servo1Raw = 1100
  m.servo8Raw = 1900
  m.servo9Raw = 1500
  m.servo16Raw = 2000
  const r = servoReadingOf(m)
  expect(r.port).toBe(1)
  expect(r.timeUsec).toBe(4200000)
  expect(r.pulses.length).toBe(SERVO_OUTPUTS)
  expect(r.pulses[0]).toBe(1100)
  expect(r.pulses[1]).toBe(0)
  expect(r.pulses[7]).toBe(1900)
  expect(r.pulses[8]).toBe(1500)
  expect(r.pulses[15]).toBe(2000)
})

it('is kept by the monitor, a port at a time, and read in the simulator\'s motor outputs', async () => {
  const rig = new Rig()
  const monitor = new ServoMonitor(rig.gcs, { system: 1, component: 1 })
  rig.sim.servoStream = true
  rig.sim.sendServo()
  await delay(40)
  expect(monitor.count).toBe(1)
  expect(monitor.pulse(0, 1)).toBe(1000)
  expect(monitor.pulse(0, 4)).toBe(1000)
  // the unused outputs are 0, a port that was not heard is 0
  expect(monitor.pulse(0, 5)).toBe(0)
  expect(monitor.pulse(1, 1)).toBe(0)
  expect(monitor.pulse(0, 17)).toBe(0)
  // a motor under test shows its throttle on its output only
  await rig.test.start(2, 20, 1.5)
  rig.sim.sendServo()
  await delay(40)
  rig.close()
  expect(monitor.pulse(0, 2)).toBe(1200)
  expect(monitor.pulse(0, 1)).toBe(1000)
  monitor.stop()
})
