// The simulated autopilot against the vehicle operations, over an in-memory pipe.
import {
  Attitude, CommandLong, MavCmd, MavLinkConnection, MavLinkError, MavLinkProtocolV2, MavParamType, MavType, MemoryStream,
  ParamValue, SysStatus, TimeSync, delay, type Received,
} from '@flight-deck/mavlink'
import {
  AutopilotVersionRead, CommandCall, ParamEncoding, ParamList, ParamWrite, TypedParamValue, VehicleDiscovery, encodingOf,
  showParam,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { type SimParam, SimulatedAutopilot } from './simulator'

const VEHICLE = { system: 1, component: 1 }

/**
 * A simulated autopilot and a ground station connected to it, both running.
 *
 * @param params the vehicle's parameters (the default ones when not given)
 * @param gcsProtocol the ground station's protocol (system 255, component 0 when not given)
 * @returns the two
 */
function connect(params?: SimParam[], gcsProtocol?: MavLinkProtocolV2): { sim: SimulatedAutopilot, gcs: MavLinkConnection } {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const sim = params === undefined ? new SimulatedAutopilot(simEnd) : new SimulatedAutopilot(simEnd, params)
  const gcs = new MavLinkConnection(gcsEnd, gcsProtocol ? { protocol: gcsProtocol } : {})
  void gcs.run()

  return { sim, gcs }
}

/**
 * Checks the commands: AUTOPILOT_VERSION, SET_MESSAGE_INTERVAL, a command it doesn't answer, and a vehicle that doesn't
 * answer for its version.
 *
 * @param sim the vehicle
 * @param gcs the ground station
 */
async function checkCommands(sim: SimulatedAutopilot, gcs: MavLinkConnection): Promise<void> {
  const version = await new AutopilotVersionRead(gcs, VEHICLE, { timeoutMs: 100 }).run()
  expect(version !== null && encodingOf(version.capabilities) === ParamEncoding.CCast).toBe(true)
  const calls = new CommandCall(gcs, VEHICLE, { timeoutMs: 100 })
  expect(await calls.setMessageInterval(Attitude.MSG_ID, 250_000)).toBe(0)
  let code = 'acked'
  try {
    await new CommandCall(gcs, VEHICLE, { timeoutMs: 20, retries: 1 }).run(MavCmd.DO_DIGICAM_CONTROL, [1.0])
  } catch (error) {
    code = error instanceof MavLinkError ? error.code : String(error)
  }
  expect(code).toBe('TIMEOUT')
  sim.answersVersion = false
  expect(await new AutopilotVersionRead(gcs, VEHICLE, { timeoutMs: 20, retries: 1 }).run()).toBeNull()
}

/**
 * Checks that a change made on the vehicle is announced.
 *
 * @param sim the vehicle
 * @param gcs the ground station
 */
async function checkAnnounced(sim: SimulatedAutopilot, gcs: MavLinkConnection): Promise<void> {
  let announced = ''
  gcs.on((r: Received) => {
    const m = r.message
    if (m instanceof ParamValue && m.paramId === 'RTL_ALT') {
      announced = `${m.paramId}=${m.paramValue}`
    }
  })
  sim.change('RTL_ALT', TypedParamValue.int(2500, MavParamType.INT32))
  await delay(10)
  expect(announced).toBe('RTL_ALT=2500')
}

it('sends heartbeats and telemetry and answers parameter requests', async () => {
  const { sim, gcs } = connect()
  const seen = new VehicleDiscovery(gcs)
  const counts = { status: 0, attitude: 0 }
  gcs.on((r: Received) => {
    counts.status += r.message instanceof SysStatus ? 1 : 0
    counts.attitude += r.message instanceof Attitude ? 1 : 0
  })
  sim.start(10)
  await delay(35)
  const list = await new ParamList(gcs, VEHICLE, ParamEncoding.CCast, { quietMs: 30 }).run()
  await checkCommands(sim, gcs)
  await checkAnnounced(sim, gcs)
  sim.rounding = ['LOIT_SPEED']
  const w = await new ParamWrite(gcs, VEHICLE, ParamEncoding.CCast)
    .run('LOIT_SPEED', TypedParamValue.real(1000.6, MavParamType.REAL32))
  sim.stop()
  const v = seen.vehicles()
  expect(v.map(x => `${x.sysid}/${x.compid} ${MavType.nameOf(x.type) ?? '?'}`).join(',')).toBe('1/1 QUADROTOR')
  expect(counts.status >= 3 && counts.attitude >= 3).toBe(true)
  expect(`${list.count} ${list.complete}`).toBe('24 true')
  expect(`${showParam(w.param.value)} ${w.verified}`).toBe('1001 false')
})

it('serves a list of 1200 parameters, downloaded complete in well under 3 s', async () => {
  // About as many as ArduPilot Copter has.
  const params: SimParam[] = Array.from({ length: 1200 }, (_, i) => ({
    id: `PARAM_${i}`,
    value: TypedParamValue.int(i, MavParamType.INT32),
  }))
  const { sim, gcs } = connect(params)
  sim.start(1000)
  const started = Date.now()
  const list = await new ParamList(gcs, VEHICLE, ParamEncoding.CCast, { quietMs: 200 }).run()
  const took = Date.now() - started
  sim.stop()
  expect(`${list.count} ${list.complete} ${list.params[1199]?.id}`).toBe('1200 true PARAM_1199')
  expect(took < 3000).toBe(true)
})

/**
 * A TIMESYNC.
 *
 * @param tc1 its tc1
 * @param ts1 its ts1
 * @param targetSystem the system it is for
 * @returns the message
 */
function timeSync(tc1: bigint, ts1: bigint, targetSystem: number): TimeSync {
  const m = new TimeSync()
  m.tc1 = tc1
  m.ts1 = ts1
  m.targetSystem = targetSystem
  m.targetComponent = 1

  return m
}

// A TIMESYNC request (`tc1` 0) is answered with `ts1` mirrored and the target the one who asked; an answer, or a request
// for another system, is not.
it('answers a TIMESYNC request with its time, the request\'s mirrored, to the one who asked', async () => {
  const { sim, gcs } = connect(undefined, new MavLinkProtocolV2(255, 191))
  const answers: TimeSync[] = []
  gcs.on((r: Received) => {
    if (r.message instanceof TimeSync) {
      answers.push(r.message)
    }
  })
  sim.start(1000)
  await gcs.send(timeSync(0n, 123456789n, 1))
  await gcs.send(timeSync(0n, 5n, 7))
  await gcs.send(timeSync(9n, 6n, 1))
  await delay(50)
  sim.stop()
  expect(`${answers.length} ${sim.timeSyncs}`).toBe('1 1')
  const a = answers[0]!
  expect(`${a.ts1} ${a.tc1 > 0n} ${a.targetSystem}/${a.targetComponent}`).toBe('123456789 true 255/191')
})

// A write keeps the parameter's firmware default (its first value, when it had none of its own), and the default is
// dropped once the value is back at it: the packed parameter file carries a default only where it differs.
it('keeps a parameter\'s firmware default across writes, and drops it once the value is back at it', async () => {
  const { sim, gcs } = connect([
    { id: 'PLAIN', value: TypedParamValue.int(5, MavParamType.INT32) },
    {
      id: 'MOVED',
      value: TypedParamValue.int(7, MavParamType.INT32),
      firmwareDefault: TypedParamValue.int(3, MavParamType.INT32),
    },
  ])
  sim.start(1000)
  const write = (id: string, v: number): Promise<unknown> => new ParamWrite(gcs, VEHICLE, ParamEncoding.CCast)
    .run(id, TypedParamValue.int(v, MavParamType.INT32))
  const shown = (i: number): string => {
    const d = sim.params[i]?.firmwareDefault

    return d === undefined ? 'none' : showParam(d)
  }
  await write('PLAIN', 9)
  await write('MOVED', 8)
  expect(`${shown(0)} ${shown(1)}`).toBe('5 3')
  await write('PLAIN', 5)
  await write('MOVED', 3)
  expect(`${shown(0)} ${shown(1)}`).toBe('none none')
  sim.change('PLAIN', TypedParamValue.int(6, MavParamType.INT32))
  expect(shown(0)).toBe('5')
  sim.stop()
  gcs.close()
})

// After `stop()` nothing it still reads starts a timer: a SET_MESSAGE_INTERVAL read before the stop and handled after
// it left an interval running, and the program that stopped it never ended.
it('starts no timer once it is stopped', async () => {
  const { sim, gcs } = connect()
  sim.start(1000)
  const ask = new CommandLong()
  ask.targetSystem = 1
  ask.targetComponent = 1
  ask.command = MavCmd.SET_MESSAGE_INTERVAL
  ask.param1 = SysStatus.MSG_ID
  ask.param2 = 500000.0
  void gcs.send(ask)
  sim.stop()
  await delay(50)

  expect(sim.stopped).toBe(true)
  expect(sim.intervals.has(SysStatus.MSG_ID)).toBe(false)
  gcs.close()
})
