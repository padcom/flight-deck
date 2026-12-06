// The compass calibration (compasscal.ts) against the simulated vehicle.
import { expect, it } from 'vitest'
import {
  MagCalProgress, MagCalReport, MavLinkConnection, MavLinkError, MavLinkProtocolV2, MavResult, MemoryStream, delay,
} from '@flight-deck/mavlink'
import {
  CompassCalibration, CompassStatus, MAX_COMPASSES, sectionLit, sectionsLit, type CompassProgress,
} from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

/** A ground station and a simulated vehicle on the ground, disarmed, with two compasses that advance by 25 % every 10 ms. */
class Rig {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station's connection. */
  readonly gcs: MavLinkConnection
  /** The calibration. */
  readonly cal: CompassCalibration

  /**
   * A rig, running.
   *
   * @param signal what cancels the calibration
   */
  constructor(signal: AbortSignal | null = null) {
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.gcs = new MavLinkConnection(gcsEnd)
    this.cal = new CompassCalibration(this.gcs, { system: 1, component: 1 }, { timeoutMs: 100, signal })
    this.sim.compass.progressMs = 10
    this.sim.compass.stepPct = 25
    void this.gcs.run()
    this.sim.start(1000)
  }

  /** Stops both ends. */
  close(): void {
    this.sim.stop()
    this.gcs.close()
  }
}

/** Every progress the callback is given, for a test to read. */
class Seen {
  /** The percents. */
  readonly percents: number[] = []
  /** The most sections lit. */
  lit = 0
  /** After how many progresses the callback stops the run (0: never). */
  stopAfter = 0
}

/**
 * A progress callback that notes what it sees.
 *
 * @param seen where it notes it
 * @returns the callback
 */
function seeing(seen: Seen): (p: CompassProgress) => boolean {
  return (p: CompassProgress) => {
    seen.percents.push(p.completionPct)
    seen.lit = Math.max(seen.lit, sectionsLit(p.completionMask))

    return seen.stopAfter === 0 || seen.percents.length < seen.stopAfter
  }
}

/**
 * How some work ended.
 *
 * @param work the work
 * @returns "none", or the code of the MavLinkError it threw
 */
async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work

    return 'none'
  } catch (error) {
    return error instanceof MavLinkError ? error.code : String(error)
  }
}

/**
 * Reads `n` progress events (the work of a page).
 *
 * @param cal the calibration
 * @param n how many
 * @param done told how many were read
 */
async function counts(cal: CompassCalibration, n: number, done: (n: number) => void): Promise<void> {
  let seen = 0
  while (seen < n) {
    // eslint-disable-next-line no-await-in-loop -- one event after the other
    const e = await cal.next(500)
    expect(e).not.toBeNull()
    seen += e?.progress ? 1 : 0
  }
  done(seen)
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

it('runs to the report of every compass and accepts nothing', async () => {
  const rig = new Rig()
  const seen = new Seen()
  const run = await rig.cal.run({}, seeing(seen), 500)
  rig.close()
  expect(run.ok).toBe(true)
  expect(run.reason).toBe('')
  expect(run.result).toBe(MavResult.ACCEPTED)
  expect(run.reports.length).toBe(2)
  expect(run.reports.map(r => `${r.compassId}:${CompassStatus.nameOf(r.status) ?? '?'}:${r.fitness}`).join(','))
    .toBe('0:SUCCESS:12.5,1:SUCCESS:12.5')
  expect(run.reports[1]?.offsets.join(',')).toBe('20,-5,2.5')
  // the sphere is lit as the percent says: 80 sections, 75 % of them when the last progress went out
  expect(seen.percents.length >= 6).toBe(true)
  expect(seen.lit).toBe(60)
  // nothing is kept and nothing is dropped by a run that ends: the user chooses
  expect(rig.sim.compass.lastAutosave).toBe(false)
  expect(rig.sim.compass.accepts).toBe(0)
  expect(rig.sim.compass.cancels).toBe(0)
  expect(rig.sim.compass.saved(0)).toBe(false)
  expect(rig.sim.compass.saved(1)).toBe(false)
})

it(
  'sends the compasses, retry, autosave, delay and reboot that were asked for, and autosave is off by default',
  async () => {
    const rig = new Rig()
    expect(await rig.cal.start({ mask: 2, retry: true, autosave: true, delayS: 3, autoreboot: true }))
      .toBe(MavResult.ACCEPTED)
    const c = rig.sim.compass
    expect(`${c.lastMask} ${c.lastRetry} ${c.lastAutosave} ${c.lastDelay} ${c.lastAutoreboot}`).toBe('2 true true 3 true')
    expect(await rig.cal.cancel()).toBe(MavResult.ACCEPTED)
    expect(await rig.cal.start()).toBe(MavResult.ACCEPTED)
    expect(`${c.lastMask} ${c.lastRetry} ${c.lastAutosave} ${c.lastDelay} ${c.lastAutoreboot}`).toBe('0 false false 0 false')
    rig.close()
  },
)

it('calibrates only the compasses asked for', async () => {
  const rig = new Rig()
  const run = await rig.cal.run({ mask: 2 }, seeing(new Seen()), 500)
  rig.close()
  expect(run.ok).toBe(true)
  expect(run.reports.map(r => r.compassId).join(',')).toBe('1')
})

it('reports a failure and why', async () => {
  const rig = new Rig()
  rig.sim.compass.failWith = CompassStatus.FAILED_RADIUS
  const run = await rig.cal.run({}, seeing(new Seen()), 500)
  rig.close()
  expect(run.ok).toBe(false)
  expect(run.reason).toBe('')
  expect(run.reports.map(r => CompassStatus.nameOf(r.status) ?? '?').join(',')).toBe('FAILED_RADIUS,FAILED_RADIUS')
})

it('is refused while armed', async () => {
  const rig = new Rig()
  // armed
  rig.sim.ticks = 5
  const run = await rig.cal.run({}, seeing(new Seen()), 200)
  rig.close()
  expect(run.reason).toBe('refused')
  expect(run.result).toBe(MavResult.FAILED)
  expect(run.reports.length).toBe(0)
  expect(rig.sim.compass.starts).toBe(0)
  expect(rig.sim.compass.cancels).toBe(0)
})

it('refuses a mask outside 0 to 255 and a compass the vehicle does not have', async () => {
  const rig = new Rig()
  expect(await rig.cal.start({ mask: 300 })).toBe(MavResult.FAILED)
  // a compass the vehicle does not have
  expect(await rig.cal.start({ mask: 8 })).toBe(MavResult.FAILED)
  expect(rig.sim.compass.starts).toBe(0)
  rig.close()
})

it('accepts the compasses the caller names and no others', async () => {
  const rig = new Rig()
  const run = await rig.cal.run({}, seeing(new Seen()), 500)
  expect(run.ok).toBe(true)
  // compass 1 only
  expect(await rig.cal.accept(2)).toBe(MavResult.ACCEPTED)
  rig.close()
  expect(rig.sim.compass.saved(0)).toBe(false)
  expect(rig.sim.compass.saved(1)).toBe(true)
  expect(rig.sim.compass.accepts).toBe(1)
})

it('accepts nothing that failed, and nothing before a run', async () => {
  const rig = new Rig()
  rig.sim.compass.failWith = CompassStatus.FAILED
  await rig.cal.run({}, seeing(new Seen()), 500)
  expect(await rig.cal.accept(0)).toBe(MavResult.FAILED)
  rig.close()
  expect(rig.sim.compass.accepts).toBe(0)
})

it('has nothing to accept before a run', async () => {
  const rig = new Rig()
  expect(await rig.cal.accept(0)).toBe(MavResult.FAILED)
  rig.close()
})

/**
 * A MAG_CAL_REPORT of a successful calibration.
 *
 * @param compassId the compass
 * @param calMask the mask
 * @returns the report
 */
function successReport(compassId: number, calMask: number): MagCalReport {
  const m = new MagCalReport()
  m.compassId = compassId
  m.calMask = calMask
  m.calStatus = CompassStatus.SUCCESS

  return m
}

it('takes no event for a compass id past 7 (200)', async () => {
  const [gcsEnd, vehicleEnd] = MemoryStream.pair()
  const vehicle = new MavLinkConnection(vehicleEnd, { protocol: new MavLinkProtocolV2(1, 1) })
  const gcs = new MavLinkConnection(gcsEnd)
  void gcs.run()
  void vehicle.run()
  const cal = new CompassCalibration(gcs, { system: 1, component: 1 }, { timeoutMs: 100 })
  const badProgress = new MagCalProgress()
  badProgress.compassId = 8
  const waiting = cal.next(150)
  await vehicle.send(successReport(200, 255))
  await vehicle.send(badProgress)
  // neither is an event
  expect(await waiting).toBeNull()
  const next = cal.next(150)
  await vehicle.send(successReport(7, 128))
  const e = await next
  expect(e).not.toBeNull()
  expect(e?.report?.compassId).toBe(7)
  expect(MAX_COMPASSES).toBe(8)
  gcs.close()
  vehicle.close()
})

it('cancels when the caller stops it', async () => {
  const rig = new Rig()
  const seen = new Seen()
  seen.stopAfter = 3
  const run = await rig.cal.run({}, seeing(seen), 500)
  await delay(40)
  rig.close()
  expect(run.reason).toBe('stopped')
  expect(run.ok).toBe(false)
  expect(rig.sim.compass.cancels).toBe(1)
  expect(rig.sim.compass.statusOf(0)).toBe(CompassStatus.NOT_STARTED)
  expect(rig.sim.compass.accepts).toBe(0)
})

it('cancels when the vehicle goes silent', async () => {
  const rig = new Rig()
  rig.sim.compass.silent = true
  const run = await rig.cal.run({}, seeing(new Seen()), 60)
  rig.close()
  expect(run.reason).toBe('silent')
  expect(rig.sim.compass.cancels).toBe(1)
})

it('cancels when it is aborted, though the signal has aborted', async () => {
  const stop = new AbortController()
  const rig = new Rig(stop.signal)
  setTimeout(() => stop.abort(), 30)
  const code = await codeOf(rig.cal.run({}, seeing(new Seen()), 500))
  rig.close()
  expect(code).toBe('ABORTED')
  // the cancel went out though the signal had aborted
  expect(rig.sim.compass.cancels).toBe(1)
  expect(rig.cal.cancelFailed).toBe(false)
})

it('says so when the link is gone and the cancel cannot be told', async () => {
  const rig = new Rig()
  const seen = new Seen()
  const run = await rig.cal.run({}, (p: CompassProgress) => {
    // the vehicle hears nothing from here, and says nothing
    rig.sim.down = true
    rig.sim.compass.mute = true
    seen.percents.push(p.completionPct)

    return true
  }, 60)
  rig.close()
  expect(run.reason).toBe('silent')
  // the cancel could not be told: it says so
  expect(rig.cal.cancelFailed).toBe(true)
})

it('is cancelled by the guard when the work ends', async () => {
  const rig = new Rig()
  let progress = 0
  await rig.cal.calibration({}, () => counts(rig.cal, 2, (n: number) => {
    progress = n
  }))
  rig.close()
  expect(progress >= 2).toBe(true)
  // the vehicle is told to cancel, so nothing that was not accepted is left (or running)
  expect(rig.sim.compass.cancels).toBe(1)
  expect(rig.cal.cancelFailed).toBe(false)
})

it('is cancelled by the guard when the work throws', async () => {
  const rig = new Rig()
  const code = await codeOf(rig.cal.calibration({}, () => throwsAtOnce()))
  rig.close()
  expect(code).toBe('WORK')
  expect(rig.sim.compass.cancels).toBe(1)
})

it('is cancelled by the guard when the work is aborted', async () => {
  const stop = new AbortController()
  const rig = new Rig(stop.signal)
  setTimeout(() => stop.abort(), 30)
  const code = await codeOf(rig.cal.calibration({}, () => waitsForever(rig.gcs, stop.signal)))
  rig.close()
  expect(code).toBe('ABORTED')
  expect(rig.sim.compass.cancels).toBe(1)
})

it('is refused by the guard while armed: the work does not run', async () => {
  const rig = new Rig()
  rig.sim.ticks = 5
  let worked = false
  const code = await codeOf(rig.cal.calibration({}, () => {
    worked = true

    return counts(rig.cal, 0, () => {})
  }))
  rig.close()
  expect(code).toBe('REFUSED')
  expect(worked).toBe(false)
})

it('is cancelled by the guard when the start was not answered', async () => {
  const rig = new Rig()
  // the vehicle starts, and the ack is lost
  rig.sim.compass.swallowAcks = 1
  let worked = false
  const code = await codeOf(rig.cal.calibration({}, () => {
    worked = true

    return counts(rig.cal, 0, () => {})
  }))
  rig.close()
  expect(code).toBe('TIMEOUT')
  expect(worked).toBe(false)
  expect(rig.sim.compass.starts).toBe(1)
  expect(rig.sim.compass.cancels).toBe(1)
})

it('is cancelled by the guard with one more try when the first cancel is not answered', async () => {
  const rig = new Rig()
  await rig.cal.calibration({}, () => {
    // the ack of the first cancel is lost
    rig.sim.compass.swallowAcks = 1

    return counts(rig.cal, 0, () => {})
  })
  rig.close()
  expect(rig.sim.compass.cancels).toBe(2)
  expect(rig.cal.cancelFailed).toBe(false)
})

it('says so when the guard cannot cancel', async () => {
  const rig = new Rig()
  const code = await codeOf(rig.cal.calibration({}, () => {
    rig.sim.compass.swallowAcks = 2

    return counts(rig.cal, 0, () => {})
  }))
  rig.close()
  expect(code).toBe('TIMEOUT')
  expect(rig.cal.cancelFailed).toBe(true)
  expect(rig.sim.compass.cancels).toBe(2)
})

it('counts and tells the lit sections of a completion mask', () => {
  const mask = [255, 1, 0, 0, 0, 0, 0, 0, 0, 128]
  expect(sectionsLit(mask)).toBe(10)
  expect([0, 8, 79].map(s => sectionLit(mask, s))).toEqual([true, true, true])
  expect([9, 78, 80, -1].map(s => sectionLit(mask, s))).toEqual([false, false, false, false])
})

it('names the statuses and tells running from done', () => {
  expect(CompassStatus.nameOf(10) ?? '').toBe('FAILED_RESIDUALS_HIGH')
  expect(CompassStatus.nameOf(11)).toBeNull()
  expect([2, 3, 4, 0].map(s => CompassStatus.isRunning(s))).toEqual([true, true, false, false])
  expect([4, 10, 3].map(s => CompassStatus.isDone(s))).toEqual([true, true, false])
})
