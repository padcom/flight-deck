// The accelerometer, gyro and level calibrations and the RC calibration flag (accelcal.ts) against the simulated vehicle.
import { expect, it } from 'vitest'
import {
  ArdupilotmegaMavCmd as ApmCmd, CommandAck, CommandLong, MavCmd, MavLinkConnection, MavLinkError, MavLinkProtocolV2,
  MavResult, MemoryStream, StatusText, delay, type Received,
} from '@flight-deck/mavlink'
import { AccelCalKind, AccelPosition, Calibration, wholeNumber } from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

/**
 * A ground station and a vehicle that is on the ground, disarmed (the first ticks), asking for a position every 15 ms.
 * The ground station waits `ackMs` for the ack of a command that calibrates.
 */
class Rig {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station's connection. */
  readonly gcs: MavLinkConnection
  /** The calibration. */
  readonly cal: Calibration
  /** The STATUSTEXTs the ground station heard. */
  readonly said: string[] = []

  /**
   * A rig, running.
   *
   * @param ackMs how long a command that calibrates waits for its ack
   * @param signal what cancels the calibration
   */
  constructor(ackMs = 500, signal: AbortSignal | null = null) {
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.gcs = new MavLinkConnection(gcsEnd)
    this.cal = new Calibration(this.gcs, { system: 1, component: 1 }, { timeoutMs: 100, signal }, ackMs)
    this.sim.calibration.repeatMs = 15
    this.sim.calibration.takesMs = 0
    this.gcs.on((r: Received) => {
      if (r.message instanceof StatusText) {
        this.said.push(r.message.text)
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

/**
 * Work that does nothing.
 *
 * @returns a promise that resolves at once
 */
function nothing(): Promise<void> {
  return Promise.resolve()
}

/**
 * Work that fails at once.
 *
 * @returns a promise that rejects
 */
function throwsAtOnce(): Promise<void> {
  return Promise.reject(new MavLinkError('WORK', 'the work failed'))
}

/**
 * Work that waits until it is cancelled.
 *
 * @param conn the connection it waits on
 * @param signal what cancels it
 */
async function waitsForever(conn: MavLinkConnection, signal: AbortSignal): Promise<void> {
  const r = await conn.waitFor(() => false, 5000, signal)
  if (r === null) {
    throw new MavLinkError('ABORTED', 'the work was cancelled')
  }
}

/**
 * How some work ended.
 *
 * @param work the work
 * @param none what is said when it did not fail
 * @returns `none`, or the code of the MavLinkError it threw
 */
async function codeOf(work: Promise<unknown>, none = 'none'): Promise<string> {
  try {
    await work

    return none
  } catch (error) {
    return error instanceof MavLinkError ? error.code : String(error)
  }
}

it('walks through the six positions the vehicle asks for, answering each once', async () => {
  const rig = new Rig()
  const placed: string[] = []
  const result = await rig.cal.run((p: number) => {
    placed.push(AccelPosition.nameOf(p) ?? '?')

    return true
  }, 500)
  rig.close()
  expect(result.ok).toBe(true)
  expect(result.reason).toBe('')
  expect(result.result).toBe(MavResult.ACCEPTED)
  expect(placed.join(',')).toBe('level,left,right,nose down,nose up,back')
  expect(result.positions.join(',')).toBe('1,2,3,4,5,6')
  expect(rig.sim.calibration.confirmed.join(',')).toBe('1,2,3,4,5,6')
  expect(rig.sim.calibration.gyroRuns).toBe(1)
  expect(rig.sim.calibration.preflightCommands).toBe(1)
  expect(rig.said[0]).toBe('Place vehicle level and press any key.')
  expect(rig.said.includes('Calibration successful')).toBe(true)
})

it('reports the failure and where it came', async () => {
  const rig = new Rig()
  rig.sim.calibration.failAt = 3
  const result = await rig.cal.run(() => true, 500)
  rig.close()
  expect(result.ok).toBe(false)
  expect(result.reason).toBe('failed')
  expect(result.positions.join(',')).toBe('1,2,3')
  expect(rig.said.includes('Calibration FAILED')).toBe(true)
})

it('ends when the user gives up', async () => {
  const rig = new Rig()
  const result = await rig.cal.run((p: number) => p < 2, 500)
  rig.close()
  expect(result.ok).toBe(false)
  expect(result.reason).toBe('abandoned')
  expect(result.positions.join(',')).toBe('1,2')
  expect(rig.sim.calibration.confirmed.join(',')).toBe('1')
})

it('says so when the vehicle never asks', async () => {
  const rig = new Rig()
  rig.sim.calibration.silent = true
  const result = await rig.cal.run(() => true, 60)
  rig.close()
  expect(result.ok).toBe(false)
  expect(result.reason).toBe('silent')
  expect(result.result).toBe(MavResult.ACCEPTED)
})

it('gives up on a vehicle that accepts none of its answers', async () => {
  const rig = new Rig()
  rig.sim.calibration.rejectPositions = true
  let placed = 0
  const result = await rig.cal.run(() => {
    placed += 1

    return true
  }, 500)
  rig.close()
  expect(result.ok).toBe(false)
  expect(result.reason).toBe('notaccepted')
  expect(placed).toBe(3)
  expect(rig.sim.calibration.confirmed.length).toBe(0)
})

it('is refused while the vehicle is armed', async () => {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(simEnd)
  const gcs = new MavLinkConnection(gcsEnd)
  const said: string[] = []
  gcs.on((r: Received) => {
    if (r.message instanceof StatusText) {
      said.push(r.message.text)
    }
  })
  void gcs.run()
  sim.start(5)
  // armed from the third tick
  await delay(40)
  const cal = new Calibration(gcs, { system: 1, component: 1 }, { timeoutMs: 100 }, 200)
  const result = await cal.run(() => true, 100)
  const gyro = await cal.gyro()
  sim.stop()
  gcs.close()
  expect(result.ok).toBe(false)
  expect(result.reason).toBe('refused')
  expect(result.result).toBe(MavResult.FAILED)
  expect(gyro).toBe(MavResult.FAILED)
  expect(said.includes('Disarm to allow calibration')).toBe(true)
  expect(sim.calibration.accelRuns).toBe(0)
})

it('is refused a position the vehicle did not ask for', async () => {
  const rig = new Rig()
  // nothing runs
  expect(await rig.cal.confirm(AccelPosition.LEFT)).toBe(MavResult.FAILED)
  expect(await rig.cal.startAccel(AccelCalKind.FULL)).toBe(MavResult.ACCEPTED)
  const first = await rig.cal.prompt(200)
  expect(first).toBe(AccelPosition.LEVEL)
  await delay(40)
  // it asks again until it is answered
  const again = await rig.cal.prompt(200)
  expect(again).toBe(AccelPosition.LEVEL)
  // the vehicle waits for level
  expect(await rig.cal.confirm(AccelPosition.BACK)).toBe(MavResult.FAILED)
  expect(await rig.cal.confirm(AccelPosition.LEVEL)).toBe(MavResult.ACCEPTED)
  rig.close()
})

it('has the gyro, level, simple and RC flag commands', async () => {
  const rig = new Rig()
  expect(await rig.cal.gyro()).toBe(MavResult.ACCEPTED)
  expect(await rig.cal.startAccel(AccelCalKind.LEVEL)).toBe(MavResult.ACCEPTED)
  expect(await rig.cal.startAccel(AccelCalKind.SIMPLE)).toBe(MavResult.ACCEPTED)
  expect(await rig.cal.startAccel(AccelCalKind.ACCEPT)).toBe(MavResult.UNSUPPORTED)
  // the RC flag: noted, and answered UNSUPPORTED as ArduPilot answers it
  expect(await rig.cal.rcCalibrating(true)).toBe(MavResult.UNSUPPORTED)
  expect(rig.sim.calibration.rcCalibrating).toBe(true)
  expect(await rig.cal.rcCalibrating(false)).toBe(MavResult.UNSUPPORTED)
  expect(rig.sim.calibration.rcCalibrating).toBe(false)
  rig.sim.calibration.gyroFails = true
  expect(await rig.cal.gyro()).toBe(MavResult.FAILED)
  rig.close()
  expect(rig.sim.calibration.gyroRuns).toBe(2)
  expect(rig.sim.calibration.levelRuns).toBe(1)
  expect(rig.sim.calibration.simpleRuns).toBe(1)
})

it('sends a command that calibrates once, and waits for the ack the vehicle gives when it is done', async () => {
  // The vehicle calibrates inside the command and acks after: slower than the ack wait of a quick command.
  const rig = new Rig(1000)
  rig.sim.calibration.takesMs = 250
  expect(await rig.cal.gyro()).toBe(MavResult.ACCEPTED)
  expect(rig.sim.calibration.preflightCommands).toBe(1)
  expect(rig.sim.calibration.gyroRuns).toBe(1)
  rig.close()
})

it('does not send it again when the ack is late', async () => {
  const rig = new Rig(60)
  rig.sim.calibration.takesMs = 250
  const code = await codeOf(rig.cal.gyro(), 'acked')
  await delay(350)
  rig.close()
  expect(code).toBe('TIMEOUT')
  // not asked again after the wait: a command sent again restarts a calibration
  expect(rig.sim.calibration.preflightCommands).toBe(1)
  expect(rig.sim.calibration.gyroRuns).toBe(1)
})

/**
 * A COMMAND_LONG of MAV_CMD_ACCELCAL_VEHICLE_POS.
 *
 * @param value its param1
 * @returns the command
 */
function vehiclePos(value: number): CommandLong {
  const c = new CommandLong()
  c.command = ApmCmd.ACCELCAL_VEHICLE_POS
  c.param1 = value

  return c
}

// A vehicle that is a connection of its own, to send what a real one could: a number a float holds that no position is.
it('ignores a request for a position that is NaN, 1e30, negative or a fraction', async () => {
  const [gcsEnd, vehicleEnd] = MemoryStream.pair()
  const vehicle = new MavLinkConnection(vehicleEnd, { protocol: new MavLinkProtocolV2(1, 1) })
  const gcs = new MavLinkConnection(gcsEnd)
  void gcs.run()
  void vehicle.run()
  const cal = new Calibration(gcs, { system: 1, component: 1 }, { timeoutMs: 100 }, 200)
  const waiting = cal.prompt(150)
  for (const value of [Number.NaN, 1.0e30, -3, 2.5]) {
    void vehicle.send(vehiclePos(value))
  }
  // none of them is a position
  expect(await waiting).toBeNull()
  const next = cal.prompt(150)
  void vehicle.send(vehiclePos(3))
  expect(await next).toBe(AccelPosition.RIGHT)
  gcs.close()
  vehicle.close()
})

/**
 * Sends the vehicle a position and a PREFLIGHT_CALIBRATION with a value that is no whole number.
 *
 * @param gcs the ground station
 * @param value the value
 */
async function sendBad(gcs: MavLinkConnection, value: number): Promise<void> {
  const c = vehiclePos(value)
  c.targetSystem = 1
  c.targetComponent = 1
  await gcs.send(c)
  const p = new CommandLong()
  p.targetSystem = 1
  p.targetComponent = 1
  p.command = MavCmd.PREFLIGHT_CALIBRATION
  p.param5 = value
  await gcs.send(p)
}

it(
  'answers a NaN, 1e30, negative or fractional number from the ground station and does not take it for anything',
  async () => {
    const rig = new Rig()
    const answers: number[] = []
    rig.gcs.on((r: Received) => {
      if (r.message instanceof CommandAck) {
        answers.push(r.message.result)
      }
    })

    for (const value of [Number.NaN, 1.0e30, -1, 1.5]) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await sendBad(rig.gcs, value)
    }
    await delay(60)
    rig.close()
    // each command is answered, none is taken for a calibration or a position
    expect(answers.length).toBe(8)
    const { calibration } = rig.sim
    expect(calibration.accelRuns + calibration.levelRuns + calibration.simpleRuns).toBe(0)
    expect(calibration.confirmed.length).toBe(0)
  },
)

it('is cleared when the work ends', async () => {
  const rig = new Rig()
  let during = false
  await rig.cal.rcCalibration(() => {
    during = rig.sim.calibration.rcCalibrating

    return nothing()
  })
  rig.close()
  expect(during).toBe(true)
  expect(rig.sim.calibration.rcCalibrating).toBe(false)
  // the set and the clear
  expect(rig.sim.calibration.preflightCommands).toBe(2)
  expect(rig.cal.rcFlagStuck).toBe(false)
})

it('is cleared when the work throws, and the error is the work\'s', async () => {
  const rig = new Rig()
  const code = await codeOf(rig.cal.rcCalibration(() => throwsAtOnce()))
  rig.close()
  expect(code).toBe('WORK')
  expect(rig.sim.calibration.rcCalibrating).toBe(false)
  expect(rig.sim.calibration.preflightCommands).toBe(2)
})

it('is cleared when the calibration is cancelled, though the signal has aborted', async () => {
  const stop = new AbortController()
  const rig = new Rig(500, stop.signal)
  setTimeout(() => stop.abort(), 40)
  const code = await codeOf(rig.cal.rcCalibration(() => waitsForever(rig.gcs, stop.signal)))
  rig.close()
  expect(code).toBe('ABORTED')
  // the clear was sent though the signal had aborted, and the vehicle has the flag off
  expect(rig.sim.calibration.rcCalibrating).toBe(false)
  expect(rig.sim.calibration.preflightCommands).toBe(2)
})

it('is cleared when the set was not answered (the vehicle may have set it)', async () => {
  const rig = new Rig()
  // the vehicle sets the flag and its ack is lost
  rig.sim.calibration.swallowAcks = 1
  let worked = false
  const code = await codeOf(rig.cal.rcCalibration(() => {
    worked = true

    return nothing()
  }))
  rig.close()
  expect(code).toBe('TIMEOUT')
  expect(worked).toBe(false)
  expect(rig.sim.calibration.rcCalibrating).toBe(false)
  expect(rig.sim.calibration.preflightCommands).toBe(2)
})

it('is cleared with one more try when the first clear is not answered', async () => {
  const rig = new Rig()
  await rig.cal.rcCalibration(() => {
    // the ack of the first clear is lost
    rig.sim.calibration.swallowAcks = 1

    return nothing()
  })
  rig.close()
  expect(rig.sim.calibration.rcCalibrating).toBe(false)
  // set, clear, clear again
  expect(rig.sim.calibration.preflightCommands).toBe(3)
  expect(rig.cal.rcFlagStuck).toBe(false)
})

it('says so when it cannot be cleared', async () => {
  const rig = new Rig()
  const code = await codeOf(rig.cal.rcCalibration(() => {
    // neither clear is answered
    rig.sim.calibration.swallowAcks = 2

    return nothing()
  }))
  rig.close()
  expect(code).toBe('TIMEOUT')
  expect(rig.cal.rcFlagStuck).toBe(true)
  expect(rig.sim.calibration.preflightCommands).toBe(3)
})

it('is refused while armed: the work does not run', async () => {
  const rig = new Rig()
  // armed
  rig.sim.ticks = 5
  let worked = false
  const code = await codeOf(rig.cal.rcCalibration(() => {
    worked = true

    return nothing()
  }))
  rig.close()
  expect(code).toBe('REFUSED')
  expect(worked).toBe(false)
  expect(rig.sim.calibration.rcCalibrating).toBe(false)
  // the set, and the clear and its retry: all refused
  expect(rig.sim.calibration.preflightCommands).toBe(3)
  expect(rig.cal.rcFlagStuck).toBe(true)
})

it('is stuck when the vehicle arms between the set and the clear', async () => {
  const rig = new Rig()
  const code = await codeOf(rig.cal.rcCalibration(() => {
    // armed after the set
    rig.sim.ticks = 5

    return nothing()
  }))
  rig.close()
  expect(code).toBe('REFUSED')
  // the vehicle still has it
  expect(rig.sim.calibration.rcCalibrating).toBe(true)
  expect(rig.cal.rcFlagStuck).toBe(true)
})

it('names the placements and the two ends', () => {
  expect(AccelPosition.nameOf(5) ?? '').toBe('nose up')
  expect(AccelPosition.nameOf(AccelPosition.FAILED) ?? '').toBe('failed')
  expect(AccelPosition.nameOf(7)).toBeNull()
  expect(AccelPosition.isPlacement(6)).toBe(true)
  expect(AccelPosition.isPlacement(0)).toBe(false)
  expect(AccelPosition.isPlacement(AccelPosition.SUCCESS)).toBe(false)
  expect(AccelPosition.isEnd(AccelPosition.SUCCESS)).toBe(true)
  expect(AccelPosition.isEnd(1)).toBe(false)
})

it('takes a float of a command for a whole number only when it is one in range', () => {
  expect(wholeNumber(3)).toBe(3)
  expect(wholeNumber(16777215)).toBe(16777215)
  expect(wholeNumber(Number.NaN)).toBe(-1)
  expect(wholeNumber(1.0e30)).toBe(-1)
  expect(wholeNumber(Number.POSITIVE_INFINITY)).toBe(-1)
  expect(wholeNumber(-1)).toBe(-1)
  expect(wholeNumber(2.5)).toBe(-1)
  expect(wholeNumber(16777217)).toBe(-1)
})
