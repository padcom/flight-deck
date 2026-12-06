// Arming, modes, pause, the emergency stop and the takeoff (arming.ts) against the simulated vehicle.
import { expect, it } from 'vitest'
import {
  CommandLong, MavCmd, MavLinkConnection, MavLinkError, MavResult, MemoryStream, StatusText, delay, type Received,
} from '@flight-deck/mavlink'
import {
  CommandCall, MAGIC_FORCE_DISARM, MAGIC_SKIP_CHECKS, MAX_TAKEOFF_M, VehicleControl, armParams, controlResult,
  emergencyStopParams, modeParams, pauseParams, prearmParams, resultName, takeoffParams, type ControlResult,
} from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

/**
 * Whether a value is one of the magic numbers.
 *
 * @param v the value
 * @returns true when it is
 */
function isMagic(v: number): boolean {
  return v === MAGIC_SKIP_CHECKS || v === MAGIC_FORCE_DISARM
}

/** A ground station and a vehicle that is disarmed (it would arm itself at its third tick: not here). */
class Rig {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station's connection. */
  readonly gcs: MavLinkConnection
  /** The control. */
  readonly control: VehicleControl
  /** The commands the vehicle was sent, as "command p1 p2 p3 p4 p5 p6 p7". */
  readonly sent: string[] = []
  /** The param2 of every COMPONENT_ARM_DISARM it was sent. */
  readonly param2: number[] = []
  /** How many parameters of every command equal 2989 or 21196. */
  magic = 0
  /** The STATUSTEXTs the ground station heard. */
  readonly texts: string[] = []

  /**
   * A rig, running.
   *
   * @param timeoutMs how long the control waits for an ack
   */
  constructor(timeoutMs = 150) {
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.sim.control.armedSet = 0
    this.gcs = new MavLinkConnection(gcsEnd)
    this.control = new VehicleControl(this.gcs, { system: 1, component: 1 }, { timeoutMs })
    this.sim.conn.on((r: Received) => this.hear(r))
    this.gcs.on((r: Received) => {
      if (r.message instanceof StatusText) {
        this.texts.push(r.message.text)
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

  /**
   * Notes a command the vehicle was sent.
   *
   * @param r the message
   */
  private hear(r: Received): void {
    const m = r.message
    if (!(m instanceof CommandLong)) {
      return
    }
    const ps = [m.param1, m.param2, m.param3, m.param4, m.param5, m.param6, m.param7]
    this.sent.push(`${m.command} ${ps.join(' ')}`)

    if (m.command === MavCmd.COMPONENT_ARM_DISARM) {
      this.param2.push(m.param2)
    }
    this.magic += ps.filter(isMagic).length
  }
}

/**
 * Whether a list is seven values, all 0 but the first.
 *
 * @param p the list
 * @returns true when it is
 */
function listIsAllZeroButParam1(p: number[]): boolean {
  return p.length === 7 && p.slice(1).every(v => v === 0)
}

/**
 * Whether a call is refused as an invalid value.
 *
 * @param call the call
 * @returns true when it is
 */
async function refusedAsInvalid(call: () => Promise<ControlResult>): Promise<boolean> {
  try {
    await call()

    return false
  } catch (error) {
    return error instanceof MavLinkError && error.code === 'INVALID_VALUE'
  }
}

/** Checks that no builder but the emergency stop's has a magic number. */
function checkNoOtherMagic(): void {
  const all: number[][] = [armParams(true), armParams(false), pauseParams(true), pauseParams(false), prearmParams()]
  for (let mode = 0; mode <= 255; mode++) {
    all.push(modeParams(mode))
  }
  expect(all.flat().filter(isMagic).length).toBe(0)
}

it('builds param2 as 0 everywhere but in the emergency stop (21196), and never 2989', () => {
  // every pure builder, every option
  expect(listIsAllZeroButParam1(armParams(true))).toBe(true)
  expect(listIsAllZeroButParam1(armParams(false))).toBe(true)
  expect(armParams(true)[0]).toBe(1)
  expect(armParams(false)[0]).toBe(0)
  expect(listIsAllZeroButParam1(pauseParams(true))).toBe(true)
  expect(listIsAllZeroButParam1(pauseParams(false))).toBe(true)
  expect(listIsAllZeroButParam1(modeParams(5))).toBe(false)
  expect(modeParams(5)[0]).toBe(1)
  expect(modeParams(5)[1]).toBe(5)

  for (const v of prearmParams()) {
    expect(v).toBe(0)
  }
  const stop = emergencyStopParams()
  expect(stop[0]).toBe(0)
  expect(stop[1]).toBe(21196)

  for (const v of stop.slice(2)) {
    expect(v).toBe(0)
  }
  checkNoOtherMagic()
})

it('sends one command per call and a magic number only for the emergency stop', async () => {
  const rig = new Rig()
  await rig.control.arm()
  await rig.control.disarm()
  await rig.control.setMode(4)
  await rig.control.pause()
  await rig.control.resume()
  await rig.control.runPrearmChecks()
  // (the vehicle is guided, not flying: pause and resume are answered, whatever the answer)
  expect(rig.sent.length).toBe(6)
  expect(rig.magic).toBe(0)
  expect(rig.param2.join(',')).toBe('0,0')
  const stop = await rig.control.emergencyStop()
  rig.close()
  expect(stop.accepted).toBe(true)
  expect(rig.sent.length).toBe(7)
  expect(rig.magic).toBe(1)
  expect(rig.param2[2]).toBe(21196)
  expect(rig.sim.control.forcedArms).toBe(0)
})

it('arms and disarms', async () => {
  const rig = new Rig()
  expect(rig.sim.control.isArmed()).toBe(false)
  const armed = await rig.control.arm()
  expect(armed.accepted).toBe(true)
  expect(armed.acknowledged).toBe(true)
  expect(armed.name).toBe('ACCEPTED')
  expect(rig.sim.control.isArmed()).toBe(true)
  const disarmed = await rig.control.disarm()
  rig.close()
  expect(disarmed.accepted).toBe(true)
  expect(rig.sim.control.isArmed()).toBe(false)
  expect(rig.sim.control.arms).toBe(1)
  expect(rig.sim.control.disarms).toBe(1)
  expect(rig.sim.control.forcedArms).toBe(0)
  expect(rig.sim.control.lastParam2).toBe(0)
})

it('is refused by a failing pre-arm check, with its text, and never forces', async () => {
  const rig = new Rig()
  rig.sim.control.prearm = 'Compasses inconsistent'
  const result = await rig.control.arm()
  const checks = await rig.control.runPrearmChecks()
  rig.close()
  expect(result.accepted).toBe(false)
  expect(result.acknowledged).toBe(true)
  expect(result.result).toBe(MavResult.FAILED)
  expect(result.name).toBe('FAILED')
  // ArduPilot answers a run of the checks ACCEPTED whatever they found: the texts say what failed
  expect(checks.name).toBe('ACCEPTED')
  expect(rig.sim.control.isArmed()).toBe(false)
  expect(rig.sim.control.arms).toBe(0)
  expect(rig.texts.join(';')).toBe('PreArm: Compasses inconsistent;PreArm: Compasses inconsistent')
  // and no forced arm was ever sent to get past it
  expect(rig.sim.control.forcedArms).toBe(0)
})

it('refuses a disarm in flight and obeys the emergency stop', async () => {
  const rig = new Rig()
  await rig.control.arm()
  rig.sim.control.flying = true
  const refused = await rig.control.disarm()
  expect(refused.result).toBe(MavResult.FAILED)
  expect(rig.sim.control.isArmed()).toBe(true)
  const stop = await rig.control.emergencyStop()
  rig.close()
  expect(stop.accepted).toBe(true)
  expect(rig.sim.control.isArmed()).toBe(false)
  expect(rig.sim.control.forcedDisarms).toBe(1)
  expect(rig.sim.control.flying).toBe(false)
})

it('changes the mode the heartbeat says, and reports a mode it refuses', async () => {
  const rig = new Rig()
  expect(rig.sim.control.mode()).toBe(0)
  const ok = await rig.control.setMode(4)
  const unknown = await rig.control.setMode(99)
  rig.sim.control.refusedModes.push(6)
  const refused = await rig.control.setMode(6)
  rig.close()
  expect(ok.accepted).toBe(true)
  expect(rig.sim.control.mode()).toBe(4)
  expect(unknown.name).toBe('FAILED')
  expect(refused.name).toBe('FAILED')
  expect(rig.sim.control.modeChanges).toBe(1)
  expect(rig.texts.join(';')).toBe('Mode change failed;Mode change failed')
})

it('sends no mode outside 0 to 255', async () => {
  const rig = new Rig()
  let refused = 0
  for (const mode of [-1, 256, 100000]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    refused += await refusedAsInvalid(() => rig.control.setMode(mode)) ? 1 : 0
  }
  rig.close()
  expect(refused).toBe(3)
  expect(rig.sent.length).toBe(0)
})

it('pauses and continues in AUTO or GUIDED only', async () => {
  const rig = new Rig()
  const stabilize = await rig.control.pause()
  await rig.control.setMode(4)
  const paused = await rig.control.pause()
  expect(rig.sim.control.paused).toBe(true)
  const resumed = await rig.control.resume()
  rig.close()
  expect(stabilize.name).toBe('FAILED')
  expect(paused.accepted).toBe(true)
  expect(resumed.accepted).toBe(true)
  expect(rig.sim.control.paused).toBe(false)
})

it('never resends a command nothing acknowledged: UNACKNOWLEDGED', async () => {
  const rig = new Rig(100)
  rig.sim.control.swallowAcks = 1
  const result = await rig.control.arm()
  // well past the time of several tries
  await delay(450)
  rig.close()
  expect(result.acknowledged).toBe(false)
  expect(result.accepted).toBe(false)
  expect(result.result).toBe(-1)
  expect(result.name).toBe('UNACKNOWLEDGED')
  // the vehicle armed all the same, and was asked once
  expect(rig.sim.control.isArmed()).toBe(true)
  expect(rig.sent.length).toBe(1)
  expect(rig.sim.control.commands).toBe(1)
})

it('skips the pre-arm checks of an arm for 21196 as it does for 2989 (the simulator counts both)', async () => {
  const rig = new Rig()
  rig.sim.control.prearm = 'Compasses inconsistent'
  // (what no VehicleControl method sends: the vehicle's side, as a ground station that is not this library could ask)
  const raw = new CommandCall(rig.gcs, { system: 1, component: 1 }, { timeoutMs: 150, retries: 0 })
  const result = await raw.run(MavCmd.COMPONENT_ARM_DISARM, [1, 21196])
  rig.close()
  expect(result).toBe(MavResult.ACCEPTED)
  expect(rig.sim.control.forcedArms).toBe(1)
  expect(rig.sim.control.isArmed()).toBe(true)
})

it('answers an arm parameter that is not 0 or 1 UNSUPPORTED', async () => {
  const rig = new Rig()
  const raw = new CommandCall(rig.gcs, { system: 1, component: 1 }, { timeoutMs: 150, retries: 0 })
  const result = await raw.run(MavCmd.COMPONENT_ARM_DISARM, [2])
  rig.close()
  expect(result).toBe(MavResult.UNSUPPORTED)
})

it('waits past IN_PROGRESS for the final ack, in the same timeout and without sending again', async () => {
  const rig = new Rig(300)
  rig.sim.control.inProgressFirst = true
  const result = await rig.control.arm()
  await delay(100)
  rig.close()
  expect(result.acknowledged).toBe(true)
  expect(result.accepted).toBe(true)
  expect(rig.sent.length).toBe(1)
  expect(rig.sim.control.commands).toBe(1)
})

it('is told by the vehicle that the checks cannot run while armed', async () => {
  const rig = new Rig()
  await rig.control.arm()
  const result = await rig.control.runPrearmChecks()
  rig.close()
  expect(result.name).toBe('TEMPORARILY_REJECTED')
})

/**
 * An armed vehicle that loses some acks, sent an emergency stop that is sent again.
 *
 * @param swallowAcks how many acks it loses
 * @returns the rig, the stop's result and how many commands the stop sent
 */
async function stopRetrying(swallowAcks: number): Promise<{ rig: Rig, result: ControlResult, sends: number }> {
  const rig = new Rig(100)
  await rig.control.arm()
  rig.sim.control.swallowAcks = swallowAcks
  const before = rig.sent.length
  const result = await rig.control.emergencyStopRetrying(100)
  await delay(250)
  rig.close()

  return { rig, result, sends: rig.sent.length - before }
}

it('sends the emergency stop again until the first ack, at most 3 times, and only the stop', async () => {
  const { rig, result, sends } = await stopRetrying(2)
  expect(result.accepted).toBe(true)
  // sent three times (two lost acks), and then no more; every one the stop: 21196 and nothing else
  expect(sends).toBe(3)
  expect(rig.param2.slice(1).join(',')).toBe('21196,21196,21196')
  expect(rig.sim.control.isArmed()).toBe(false)
})

it('sends the emergency stop once when it is answered', async () => {
  const { result, sends } = await stopRetrying(0)
  expect(result.accepted).toBe(true)
  expect(sends).toBe(1)
})

it('gives up on an emergency stop nothing answers after 3 sends', async () => {
  const { result, sends } = await stopRetrying(5)
  expect(result.acknowledged).toBe(false)
  expect(sends).toBe(3)
})

it('is ignored by a vehicle it is not addressed to', async () => {
  const rig = new Rig(100)
  const other = new VehicleControl(rig.gcs, { system: 7, component: 1 }, { timeoutMs: 100 })
  const result = await other.arm()
  rig.close()
  expect(result.acknowledged).toBe(false)
  expect(rig.sim.control.isArmed()).toBe(false)
})

it('keeps the simulator\'s old behaviour: armed at the third tick, disarmed again after a reboot', async () => {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(simEnd)
  const gcs = new MavLinkConnection(gcsEnd)
  void gcs.run()
  sim.start(10)
  expect(sim.control.isArmed()).toBe(false)
  await delay(120)
  expect(sim.control.isArmed()).toBe(true)
  expect(sim.control.mode()).toBe(5)
  sim.reboot()
  expect(sim.control.isArmed()).toBe(false)
  sim.stop()
  gcs.close()
})

it('builds a takeoff of its altitude only, and never with a magic number', () => {
  const p = takeoffParams(12.5)
  expect(p.length).toBe(7)
  expect(p[6]).toBe(12.5)

  for (const v of p.slice(0, 6)) {
    expect(v).toBe(0)
  }

  // no magic number in any takeoff
  for (const altitude of [0.5, 2, 50, MAX_TAKEOFF_M]) {
    expect(takeoffParams(altitude).some(isMagic)).toBe(false)
  }
})

it('sends no takeoff altitude that is not above 0 and at most 1000 m', async () => {
  const rig = new Rig()
  let refused = 0
  for (const altitude of [0, -1, Number.NaN, MAX_TAKEOFF_M + 1]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    refused += await refusedAsInvalid(() => rig.control.takeoff(altitude)) ? 1 : 0
  }
  rig.close()
  expect(refused).toBe(4)
  expect(rig.sent.length).toBe(0)
})

it('takes off only when armed and on the ground, and then a disarm in flight is refused', async () => {
  const rig = new Rig()
  // disarmed
  const disarmed = await rig.control.takeoff(10)
  expect(disarmed.accepted).toBe(false)
  expect(disarmed.name).toBe('FAILED')
  await rig.control.arm()
  await rig.control.setMode(4)
  const taken = await rig.control.takeoff(10)
  expect(taken.accepted).toBe(true)
  expect(rig.sim.control.takeoffs).toBe(1)
  expect(rig.sim.control.takeoffAltitude).toBe(10)
  expect(rig.sim.control.flying).toBe(true)
  // flying: another takeoff is refused, and so is a normal disarm
  const again = await rig.control.takeoff(20)
  const disarm = await rig.control.disarm()
  rig.close()
  expect(again.accepted).toBe(false)
  expect(disarm.accepted).toBe(false)
  expect(rig.sim.control.takeoffs).toBe(1)
  // the altitude is param7 of NAV_TAKEOFF
  const takeoffs = rig.sent.filter(line => line.startsWith('22 '))
  expect(takeoffs.join('|')).toBe('22 0 0 0 0 0 0 10|22 0 0 0 0 0 0 10|22 0 0 0 0 0 0 20')
  expect(rig.magic).toBe(0)
})

/**
 * Whether an armed vehicle in a mode takes off.
 *
 * @param mode the mode
 * @returns true when the takeoff is accepted
 */
async function takesOffIn(mode: number): Promise<boolean> {
  const rig = new Rig()
  await rig.control.arm()
  await rig.control.setMode(mode)
  const got = await rig.control.takeoff(10)
  rig.close()

  return got.accepted
}

// Which Copter modes take off on a NAV_TAKEOFF that needs a position (param3 0), as ArduCopter's
// `has_user_takeoff(true)` has it: GUIDED (and AVOID_ADSB, GUIDED_NOGPS and FOLLOW, which inherit it), LOITER, POSHOLD
// and ZIGZAG do; STABILIZE, ALT_HOLD, AUTO, RTL, LAND, SPORT and the like do not. (The Drone Configurator's own rule is
// stricter: its Take off puts the vehicle in GUIDED first.)
it('takes off in GUIDED (and the guided modes), LOITER, POSHOLD and ZIGZAG and in no other mode', async () => {
  let accepted = ''
  let refused = ''
  for (const mode of [0, 2, 3, 4, 5, 6, 9, 13, 16, 19, 20, 23, 24]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    if (await takesOffIn(mode)) {
      accepted += `${mode} `
    } else {
      refused += `${mode} `
    }
  }
  expect(accepted).toBe('4 5 16 19 20 23 24 ')
  expect(refused).toBe('0 2 3 6 9 13 ')
})

it('never sends a takeoff again that nothing acknowledged', async () => {
  const rig = new Rig(80)
  await rig.control.arm()
  await rig.control.setMode(4)
  rig.sim.control.swallowAcks = 1
  const lost = await rig.control.takeoff(10)
  await delay(200)
  rig.close()
  expect(lost.acknowledged).toBe(false)
  expect(lost.name).toBe('UNACKNOWLEDGED')
  // it was carried out once, and never sent again
  expect(rig.sim.control.takeoffs).toBe(1)
  expect(rig.sent.filter(line => line.startsWith('22 ')).length).toBe(1)
})

it('names a result', () => {
  expect(resultName(MavResult.ACCEPTED)).toBe('ACCEPTED')
  expect(resultName(MavResult.FAILED)).toBe('FAILED')
  expect(resultName(-1)).toBe('UNACKNOWLEDGED')
  expect(controlResult(MavResult.TEMPORARILY_REJECTED).accepted).toBe(false)
  expect(controlResult(MavResult.ACCEPTED).accepted).toBe(true)
})
