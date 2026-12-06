// Operations against a simulated autopilot on the other end of an in-memory pipe.
import {
  Heartbeat, MavAutopilot, MavLinkConnection, MavLinkError, MavLinkProtocolV2, MavParamType, MavType, MemoryStream,
  ParamRequestList, ParamRequestRead, ParamSet, ParamValue, type Received, delay,
} from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import {
  HeartbeatSender, ParamList, type ParamOptions, ParamRead, ParamWrite, type Target, type Vehicle, VehicleDiscovery,
} from './operations'
import { ParamEncoding, TypedParamValue, decodeParam, encodeParam, showParam } from './params'

/** A pretend ArduPilot (system 1, component 1, C-cast encoding) with a few parameters. */
class Autopilot {
  /** Its connection. */
  readonly conn: MavLinkConnection
  private readonly names = ['ARMING_CHECK', 'BATT_CAPACITY', 'SERIAL0_BAUD', 'WPNAV_SPEED', 'FENCE_ENABLE']
  private readonly values: TypedParamValue[] = [
    TypedParamValue.int(1, MavParamType.INT32),
    TypedParamValue.int(5200, MavParamType.INT32),
    TypedParamValue.int(115, MavParamType.INT32),
    TypedParamValue.real(1000, MavParamType.REAL32),
    TypedParamValue.int(0, MavParamType.INT8),
  ]

  /** Indexes the first list download leaves out (a lossy link). */
  drop: number[] = [1, 3]
  /** Holds the list back, answering only reads (ArduPilot with a radio whose buffer is full). */
  held = false
  /** Answers nothing. */
  silent = false
  /** Rounds REAL32 writes to whole numbers (an autopilot that changes what it's given). */
  rounding = false
  /** How many times the list was asked for. */
  lists = 0

  /**
   * An autopilot.
   *
   * @param stream its end of the pipe
   */
  constructor(stream: MemoryStream) {
    this.conn = new MavLinkConnection(stream, { protocol: new MavLinkProtocolV2(1, 1) })
    this.conn.on(r => this.handle(r))
  }

  /**
   * Answers a request, unless silent.
   *
   * @param r the message
   */
  private handle(r: Received): void {
    if (!this.silent) {
      this.answer(r.message)
    }
  }

  /**
   * Answers a request.
   *
   * @param m the message
   */
  private answer(m: Received['message']): void {
    if (m instanceof ParamRequestList) {
      this.list()
    } else if (m instanceof ParamRequestRead) {
      this.read(m)
    } else if (m instanceof ParamSet) {
      this.set(m)
    }
  }

  /**
   * Answers a PARAM_REQUEST_READ (by index, or by name for index -1).
   *
   * @param m the message
   */
  private read(m: ParamRequestRead): void {
    this.send(m.paramIndex >= 0 ? m.paramIndex : this.names.indexOf(m.paramId))
  }

  /** Sends the list (without the dropped ones the first time). */
  private list(): void {
    this.lists += 1
    const sent = this.held ? [] : this.names
    sent.forEach((_, i) => {
      if (this.lists > 1 || !this.drop.includes(i)) {
        this.send(i)
      }
    })
  }

  /**
   * Takes a PARAM_SET and answers it.
   *
   * @param m the message
   */
  private set(m: ParamSet): void {
    const i = this.names.indexOf(m.paramId)
    const v = decodeParam(m.paramValue, m.paramType, ParamEncoding.CCast)
    if (i >= 0) {
      this.values[i] = v.kind === 'Real' && this.rounding ? TypedParamValue.real(Math.round(v.value), v.type) : v
      this.send(i)
    }
  }

  /**
   * Sends a parameter's PARAM_VALUE.
   *
   * @param i its index (nothing for -1)
   */
  private send(i: number): void {
    const v = this.values[i]
    if (v === undefined) {
      return
    }
    const p = new ParamValue()
    p.paramId = this.names[i]!
    p.paramCount = this.names.length
    p.paramIndex = i
    p.paramType = v.type
    p.paramValue = encodeParam(v, ParamEncoding.CCast)
    void this.conn.send(p)
  }
}

const VEHICLE: Target = { system: 1, component: 1 }
const FAST: ParamOptions = { quietMs: 50, timeoutMs: 100, retries: 2 }

/**
 * A ground station and an autopilot, both running.
 *
 * @returns them
 */
function link(): { gcs: MavLinkConnection, ap: Autopilot } {
  const [a, b] = MemoryStream.pair()
  const gcs = new MavLinkConnection(a)
  const ap = new Autopilot(b)
  void gcs.run()
  void ap.conn.run()

  return { gcs, ap }
}

/**
 * The code of the MavLinkError `work` fails with, or `ok`.
 *
 * @param work the work
 * @returns the code
 */
async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work

    return 'ok'
  } catch (error) {
    if (error instanceof MavLinkError) {
      return error.code
    }
    throw error
  }
}

/**
 * Vehicles as text.
 *
 * @param v the vehicles
 * @returns the text
 */
function shownVehicles(v: Vehicle[]): string {
  return v.map(x => `${x.sysid}/${x.compid} ${MavType.nameOf(x.type) ?? '?'}`).join(',')
}

it('cancel through an AbortSignal', async () => {
  const { gcs, ap } = link()
  ap.silent = true
  const ac = new AbortController()
  const started = Date.now()
  const options = { timeoutMs: 5000, retries: 3, signal: ac.signal }
  const pending = new ParamRead(gcs, VEHICLE, ParamEncoding.CCast, options).run('ARMING_CHECK')
  await delay(30)
  ac.abort()
  const code = await codeOf(pending)
  gcs.close()
  // Right away, not after 4 × 5 s.
  expect(`${code} ${Date.now() - started < 1000}`).toBe('ABORTED true')
})

it('download the parameter list, asking again for what went missing', async () => {
  const { gcs } = link()
  const result = await new ParamList(gcs, VEHICLE, ParamEncoding.CCast, FAST).run()
  gcs.close()
  expect(`${result.count} ${result.complete} missing ${result.missing.length}`).toBe('5 true missing 0')
  expect(result.params.map(p => `${p.id}=${showParam(p.value)}`).join(','))
    .toBe('ARMING_CHECK=1,BATT_CAPACITY=5200,SERIAL0_BAUD=115,WPNAV_SPEED=1000,FENCE_ENABLE=0')
})

it('report an incomplete list as incomplete', async () => {
  const { gcs, ap } = link()
  // It answers the list once (without two of them), then nothing: the reads by index go unanswered.
  const pending = new ParamList(gcs, VEHICLE, ParamEncoding.CCast, FAST).run()
  await delay(20)
  ap.silent = true
  const r = await pending
  gcs.close()
  expect(`${r.count} ${r.complete} missing ${r.missing.join(',')} got ${r.params.length}`).toBe('5 false missing 1,3 got 3')
})

it('read by index a list the autopilot holds back', async () => {
  const { gcs, ap } = link()
  ap.held = true
  const r = await new ParamList(gcs, VEHICLE, ParamEncoding.CCast, FAST).run()
  expect(`${r.count} ${r.complete} got ${r.params.length} lists ${ap.lists}`).toBe('5 true got 5 lists 1')
  // Asked to go by index, it does not ask for the list at all.
  const byIndex = await new ParamList(gcs, VEHICLE, ParamEncoding.CCast, { ...FAST, byIndex: true }).run()
  gcs.close()
  expect(`${byIndex.complete} got ${byIndex.params.length} lists ${ap.lists}`).toBe('true got 5 lists 1')
})

it('read a parameter by name', async () => {
  const { gcs } = link()
  const p = await new ParamRead(gcs, VEHICLE, ParamEncoding.CCast, FAST).run('BATT_CAPACITY')
  gcs.close()
  expect(`${p.id} ${p.index} ${showParam(p.value)}`).toBe('BATT_CAPACITY 1 5200')
})

it('time out a read nobody answers', async () => {
  const { gcs, ap } = link()
  ap.silent = true
  const code = await codeOf(new ParamRead(gcs, VEHICLE, ParamEncoding.CCast, FAST).run('ARMING_CHECK'))
  gcs.close()
  expect(code).toBe('TIMEOUT')
})

it('write a parameter and verify the read-back, reporting a changed value', async () => {
  const { gcs, ap } = link()
  const w = new ParamWrite(gcs, VEHICLE, ParamEncoding.CCast, FAST)
  const ok = await w.run('WPNAV_SPEED', TypedParamValue.real(750, MavParamType.REAL32))
  expect(`${showParam(ok.param.value)} ${ok.verified}`).toBe('750 true')
  // An autopilot that rounds: the reply is reported, but not as verified.
  ap.rounding = true
  const rounded = await w.run('WPNAV_SPEED', TypedParamValue.real(512.75, MavParamType.REAL32))
  gcs.close()
  expect(`${showParam(rounded.param.value)} ${rounded.verified}`).toBe('513 false')
})

it('discover vehicles and send heartbeats', async () => {
  const [a, b] = MemoryStream.pair()
  const gcs = new MavLinkConnection(a)
  const vehicle = new MavLinkConnection(b, { protocol: new MavLinkProtocolV2(1, 1) })
  const seen = new VehicleDiscovery(gcs)
  const heard = new VehicleDiscovery(vehicle)
  void gcs.run()
  void vehicle.run()
  const h = new Heartbeat()
  h.type = MavType.QUADROTOR
  h.autopilot = MavAutopilot.ARDUPILOTMEGA
  await vehicle.send(h)
  const beats = new HeartbeatSender(gcs, 20)
  beats.start()
  await delay(70)
  beats.stop()
  gcs.close()
  expect(shownVehicles(seen.vehicles())).toBe('1/1 QUADROTOR')
  expect(shownVehicles(heard.vehicles())).toBe('254/1 GCS')
})
