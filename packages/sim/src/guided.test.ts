// Guided control: DO_REPOSITION and DO_SET_HOME as COMMAND_INT, DO_CHANGE_SPEED, the change of altitude, and the
// simulated vehicle that flies to a target (arming.ts has the protocol and the ArduCopter source it comes from).
import { expect, it } from 'vitest'
import {
  CommandInt, CommandLong, MavCmd, MavLinkConnection, MavLinkError, MavResult, MemoryStream, type Received,
} from '@flight-deck/mavlink'
import {
  CommandCall, MAX_REPOSITION_M, MAX_SPEED_MS, VehicleControl, degreesE7, homeHereParams, repositionParams, speedParams,
  type ControlResult,
} from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

/** The home of the simulated vehicle's latitude, as `SimControl` starts it, in degrees. */
const HOME_LAT = 52.2297

/** The home of the simulated vehicle's longitude, in degrees. */
const HOME_LON = 21.0122

/** A ground station and an armed vehicle in GUIDED (or not), that records what it was sent. */
class Rig {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station's connection. */
  readonly gcs: MavLinkConnection
  /** The control. */
  readonly control: VehicleControl
  /** The COMMAND_INTs it was sent, as "command frame param1 param2 param3 param4 x y z". */
  readonly ints: string[] = []
  /** The COMMAND_LONGs it was sent, as "command p1 p2 p3 p4 p5 p6 p7". */
  readonly longs: string[] = []

  /**
   * A rig, running.
   *
   * @param armed whether the vehicle is armed
   * @param mode its mode
   */
  constructor(armed: boolean, mode: number) {
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.sim.control.armedSet = armed ? 1 : 0
    this.sim.control.modeSet = mode
    this.gcs = new MavLinkConnection(gcsEnd)
    this.control = new VehicleControl(this.gcs, { system: 1, component: 1 }, { timeoutMs: 150 })
    this.sim.conn.on((r: Received) => this.hear(r))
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
    if (m instanceof CommandInt) {
      const p = [m.param1, m.param2, m.param3, m.param4, m.param5, m.param6, m.param7]
      this.ints.push(`${m.command} ${m.frame} ${p.join(' ')}`)
    } else if (m instanceof CommandLong) {
      this.longs.push(`${m.command} ${m.param1} ${m.param2} ${m.param3} ${m.param4} ${m.param5} ${m.param6} ${m.param7}`)
    }
  }
}

/**
 * The repositions and changes of altitude that must be refused before anything is sent.
 *
 * @param c the control
 * @returns each call
 */
function badPlaces(c: VehicleControl): (() => Promise<ControlResult>)[] {
  const nan = Number.NaN
  const inf = Number.POSITIVE_INFINITY

  return [
    () => c.reposition(91, 21, 10),
    () => c.reposition(-91, 21, 10),
    () => c.reposition(52, 181, 10),
    () => c.reposition(nan, 21, 10),
    () => c.reposition(52, nan, 10),
    () => c.reposition(52, 21, -1),
    () => c.reposition(52, 21, nan),
    () => c.reposition(52, 21, MAX_REPOSITION_M + 1),
    () => c.changeAltitude(52, 21, -5),
    // 0, 0 and an altitude of 0 are "here" and "the current altitude" to a vehicle, which DENIES them
    () => c.reposition(0, 0, 10),
    () => c.reposition(52, 21, 0),
    () => c.reposition(inf, 21, 10),
    () => c.reposition(52, 21, inf),
    () => c.changeAltitude(0, 0, 10),
  ]
}

/**
 * The speeds and homes that must be refused before anything is sent.
 *
 * @param c the control
 * @returns each call
 */
function badSpeedsAndHomes(c: VehicleControl): (() => Promise<ControlResult>)[] {
  const nan = Number.NaN
  const inf = Number.POSITIVE_INFINITY

  return [
    () => c.setSpeed(0),
    () => c.setSpeed(-3),
    () => c.setSpeed(nan),
    () => c.setSpeed(MAX_SPEED_MS + 1),
    () => c.setHome(95, 21, 100),
    () => c.setHome(52, 21, nan),
    () => c.setHome(0, 0, 100),
    () => c.setHome(52, 21, inf),
    () => c.setHome(52, 21, -inf),
    () => c.setHome(52, 21, -20000),
    () => c.setHome(52, 21, 100001),
  ]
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

it('sends nothing for a place, an altitude, a speed or a home that is not one', async () => {
  const rig = new Rig(true, 4)
  let refused = 0
  for (const call of [...badPlaces(rig.control), ...badSpeedsAndHomes(rig.control)]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    refused += await refusedAsInvalid(call) ? 1 : 0
  }
  rig.close()
  expect(refused).toBe(25)
  expect(rig.ints.length).toBe(0)
  expect(rig.longs.length).toBe(0)
})

it('writes a place as degrees times 1e7, and builds parameters that change nothing else', () => {
  expect(degreesE7(52.2297, 90, 'a latitude')).toBe(522297000)
  expect(degreesE7(-21.0122, 180, 'a longitude')).toBe(-210122000)
  expect(degreesE7(52.229712345, 90, 'a latitude')).toBe(522297123)
  expect(degreesE7(90, 90, 'a latitude')).toBe(900000000)
  // a reposition never changes the mode or the speed by itself
  expect(repositionParams()[0]).toBe(-1)
  expect(repositionParams()[1]).toBe(0)
  expect(speedParams(7.5)[1]).toBe(7.5)
  expect(homeHereParams()[0]).toBe(1)
})

it('is refused outside GUIDED, and never changes the mode', async () => {
  const rig = new Rig(true, 5)
  const got = await rig.control.reposition(52.23, 21.02, 20)
  rig.close()
  expect(got.accepted).toBe(false)
  expect(got.name).toBe('DENIED')
  expect(rig.sim.control.repositions).toBe(0)
  expect(rig.sim.control.mode()).toBe(5)
  // the change-mode bit (param2) is never set
  expect(rig.ints.length).toBe(1)
  expect(rig.ints[0]).toBe('192 6 -1 0 0 0 522300000 210200000 20')
})

it('loads the target of a reposition in GUIDED, as a COMMAND_INT relative to home', async () => {
  const rig = new Rig(true, 4)
  const got = await rig.control.reposition(52.2301, 21.0131, 25.5)
  rig.close()
  expect(got.accepted).toBe(true)
  expect(rig.sim.control.repositions).toBe(1)
  expect(rig.sim.control.targetLat).toBe(522301000)
  expect(rig.sim.control.targetLon).toBe(210131000)
  expect(rig.sim.control.targetHeight).toBe(25.5)
  expect(rig.sim.control.mode()).toBe(4)
  expect(rig.sim.control.modeChanges).toBe(0)
  // a COMMAND_INT, in the frame relative to home
  expect(rig.ints.length).toBe(1)
  expect(rig.ints[0]).toBe('192 6 -1 0 0 0 522301000 210131000 25.5')
  expect(rig.longs.length).toBe(0)
})

it('changes the altitude as a reposition to the same place', async () => {
  const rig = new Rig(true, 4)
  const got = await rig.control.changeAltitude(HOME_LAT, HOME_LON, 40)
  rig.close()
  expect(got.accepted).toBe(true)
  expect(rig.ints[0]).toBe('192 6 -1 0 0 0 522297000 210122000 40')
  expect(rig.sim.control.targetHeight).toBe(40)
})

it('sets the ground speed with DO_CHANGE_SPEED', async () => {
  const rig = new Rig(true, 4)
  const got = await rig.control.setSpeed(8)
  rig.close()
  expect(got.accepted).toBe(true)
  expect(rig.sim.control.groundSpeed).toBe(8)
  // DO_CHANGE_SPEED: ground speed (1), the speed, throttle unchanged (-1)
  expect(rig.longs.join('|')).toBe('178 1 8 -1 0 0 0 0')
})

it('sets home to where the vehicle is, or to a place', async () => {
  const rig = new Rig(false, 0)
  const here = await rig.control.setHomeHere()
  expect(here.accepted).toBe(true)
  const there = await rig.control.setHome(52.2, 21.1, 120)
  rig.close()
  expect(there.accepted).toBe(true)
  expect(rig.sim.control.homeSets).toBe(2)
  expect(rig.sim.control.homeLat).toBe(522000000)
  expect(rig.sim.control.homeLon).toBe(211000000)
  expect(rig.longs.join('|')).toBe('179 1 0 0 0 0 0 0')
  // the place goes as a COMMAND_INT in the global frame (0), param1 0
  expect(rig.ints.join('|')).toBe('179 0 0 0 0 0 522000000 211000000 120')
})

it('is refused a home by a vehicle that has no EKF origin', async () => {
  const rig = new Rig(false, 0)
  rig.sim.control.noEkfOrigin = true
  const got = await rig.control.setHomeHere()
  rig.close()
  expect(got.accepted).toBe(false)
  expect(got.name).toBe('FAILED')
  expect(rig.sim.control.homeSets).toBe(0)
})

// What a vehicle answers to a reposition that the library would not send: the library is skipped, to see the simulator
// say what ArduPilot says.
it(
  'is denied by a vehicle for 0, 0 and for an altitude of 0 above home, and takes an altitude above sea level from the home\'s',
  async () => {
    const rig = new Rig(true, 4)
    const raw = new CommandCall(rig.gcs, { system: 1, component: 1 }, { timeoutMs: 150, retries: 0 })
    // latitude and longitude 0, 0 (Location::sanitize, Location.cpp:541)
    const here = await raw.runInt(MavCmd.DO_REPOSITION, { frame: 6, x: 0, y: 0, z: 20 }, [-1, 0, 0, 0])
    // an altitude of 0 above home (Location.cpp:548)
    const now = await raw.runInt(MavCmd.DO_REPOSITION, { frame: 6, x: 522300000, y: 210200000, z: 0 }, [-1, 0, 0, 0])
    expect(here).toBe(MavResult.DENIED)
    expect(now).toBe(MavResult.DENIED)
    expect(rig.sim.control.repositions).toBe(0)
    // an altitude in frame 0 is above SEA LEVEL (0 there is an altitude, not "now"): accepted
    const amsl = await raw.runInt(MavCmd.DO_REPOSITION, { frame: 0, x: 522300000, y: 210200000, z: 130 }, [-1, 0, 0, 0])
    rig.close()
    expect(amsl).toBe(MavResult.ACCEPTED)
    // sea level 130 m, home at 100 m: 30 m above home
    expect(rig.sim.control.targetHeight).toBe(30)
  },
)

it('moves the home\'s altitude, and every height above home with it', async () => {
  const rig = new Rig(true, 4)
  const { control } = rig.sim
  await rig.control.takeoff(10)
  control.advance(4)
  expect(control.height).toBe(10)
  expect(control.homeAmsl).toBe(100)
  // home here, 10 m up: the vehicle is 0 m above the new home, which is 10 m higher above sea level
  const here = await rig.control.setHomeHere()
  expect(here.accepted).toBe(true)
  expect(control.homeAmsl).toBe(110)
  expect(control.height).toBe(0)
  // home at a place 20 m below that (90 m above sea level): the same vehicle is 20 m above it
  const there = await rig.control.setHome(52.2, 21.1, 90)
  rig.close()
  expect(there.accepted).toBe(true)
  expect(control.homeAmsl).toBe(90)
  expect(control.height).toBe(20)
})

it('never sends a reposition again that nothing acknowledged', async () => {
  const rig = new Rig(true, 4)
  rig.sim.control.swallowAcks = 1
  const got = await rig.control.reposition(52.23, 21.02, 20)
  rig.close()
  expect(got.acknowledged).toBe(false)
  expect(got.name).toBe('UNACKNOWLEDGED')
  // carried out, and sent exactly once
  expect(rig.sim.control.repositions).toBe(1)
  expect(rig.ints.length).toBe(1)
})

/** A vehicle that is not flying stays where it is. */
async function checkGrounded(): Promise<void> {
  const grounded = new Rig(true, 4)
  await grounded.control.reposition(HOME_LAT + 0.01, HOME_LON, 20)
  grounded.sim.control.advance(100)
  grounded.close()
  expect(grounded.sim.control.lat).toBe(522297000)
  expect(grounded.sim.control.height).toBe(0)
}

it('flies to the target at its speed, climbing as it goes, and not before it has taken off', async () => {
  const rig = new Rig(true, 4)
  const up = await rig.control.takeoff(10)
  expect(up.accepted).toBe(true)
  const { control } = rig.sim
  // 2.5 m/s: 4 s up
  control.advance(2)
  expect(control.height).toBe(5)
  control.advance(2)
  expect(control.height).toBe(10)
  // a target about 55 m north of home, 20 m up; ground speed 5 m/s by default
  const to = await rig.control.reposition(HOME_LAT + 0.0005, HOME_LON, 20)
  rig.close()
  expect(to.accepted).toBe(true)
  control.advance(4)
  expect(control.lat > 522297000).toBe(true)
  expect(control.lat < 522302000).toBe(true)
  expect(control.height).toBe(20)
  control.advance(60)
  expect(control.lat).toBe(522302000)
  expect(control.lon).toBe(210122000)
  await checkGrounded()
})
