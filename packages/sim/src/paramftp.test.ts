// ParamFtp and ParamDownload against the simulated vehicle: the same parameters as the list, and the way back to the
// list.
import {
  MavLinkConnection, MavLinkError, MavParamType, MavProtocolCapability, MemoryStream, ParamRequestList, delay, type Received,
} from '@flight-deck/mavlink'
import {
  FtpError, ParamDownload, ParamEncoding, ParamFtp, ParamList, TypedParamValue, encodeParamPack, fallbackOf, hasFtpBit,
  showParam, type DownloadProgress, type PackedParam, type Param, type ParamDownloadOptions, type ParamDownloadResult,
  type Target,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot, defaultSimParams, type SimParam } from './simulator'

const VEHICLE: Target = { system: 1, component: 1 }
// Windows is slow to schedule: the windows are long enough that a pause of a few hundred ms does not end anything early.
const FAST: ParamDownloadOptions = { timeoutMs: 500, retries: 2, quietMs: 300, silenceMs: 500 }

/** A ground station and a simulated vehicle, both running. */
interface Rig {
  /** The ground station's connection. */
  gcs: MavLinkConnection
  /** The vehicle. */
  sim: SimulatedAutopilot
}

/**
 * A ground station and a vehicle with these parameters on the two ends of a pipe, both running.
 *
 * @param params the vehicle's parameters
 * @returns the two
 */
function rig(params: SimParam[]): Rig {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  const sim = new SimulatedAutopilot(simEnd, params)
  void gcs.run()
  void sim.conn.run()

  return { gcs, sim }
}

/**
 * `count` parameters, every third a float.
 *
 * @param count how many
 * @returns them
 */
function many(count: number): SimParam[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `P${i % 90}_V${i}`,
    value: i % 3 === 0 ? TypedParamValue.real(i * 0.25, MavParamType.REAL32) : TypedParamValue.int(i - 500, MavParamType.INT32),
  }))
}

/**
 * A parameter as one line.
 *
 * @param p the parameter
 * @returns the line
 */
function shown(p: Param): string {
  return `${p.index} ${p.id} ${showParam(p.value)}`
}

/**
 * How many FTP requests the vehicle got.
 *
 * @param r the rig
 * @returns how many
 */
function ftpRequests(r: Rig): number {
  return r.sim.ftpLog.length
}

/**
 * The options of FAST with more.
 *
 * @param more the more
 * @returns the options
 */
function fastWith(more: ParamDownloadOptions): ParamDownloadOptions {
  return { ...FAST, ...more }
}

/**
 * A download of the rig's vehicle's parameters.
 *
 * @param r the rig
 * @param options how
 * @param progress the progress callback
 * @returns what came
 */
function download(r: Rig, options = FAST, progress?: DownloadProgress): Promise<ParamDownloadResult> {
  return new ParamDownload(r.gcs, VEHICLE, ParamEncoding.CCast, options).run(progress)
}

/**
 * The error `work` fails with; the test fails when it does not fail.
 *
 * @param work what should fail
 * @returns the error
 */
async function failure(work: () => Promise<unknown>): Promise<Error> {
  try {
    await work()
  } catch (error) {
    if (error instanceof Error) {
      return error
    }
    throw error
  }
  throw new Error('it did not fail')
}

/**
 * The code of the FtpError `work` fails with ("not an FtpError: …" for another failure).
 *
 * @param work what should fail
 * @returns the code
 */
async function ftpCodeOf(work: () => Promise<unknown>): Promise<string> {
  const e = await failure(work)

  return e instanceof FtpError ? e.code : `not an FtpError: ${e.message}`
}

/**
 * Counts the PARAM_REQUEST_LIST the vehicle gets.
 *
 * @param r the rig
 * @returns the count, as it grows
 */
function listRequests(r: Rig): { count: number } {
  const seen = { count: 0 }
  r.sim.conn.on((m: Received) => {
    seen.count += m.message instanceof ParamRequestList ? 1 : 0
  })

  return seen
}

/**
 * The item at `i`; the test fails when there is none.
 *
 * @param list the list
 * @param i the index
 * @returns the item
 */
function nth<T>(list: T[], i: number): T {
  const item = list[i]
  if (item === undefined) {
    throw new Error(`no item ${i}`)
  }

  return item
}

/** What a progress callback was called with. */
class Seen {
  /** The received counts. */
  readonly received: number[] = []
  /** The totals. */
  readonly totals: number[] = []
  /** The units. */
  readonly units: string[] = []
  /**
   * The callback.
   *
   * @param received what has arrived
   * @param total what will
   * @param unit what they count
   */
  readonly progress: DownloadProgress = (received, total, unit) => {
    this.received.push(received)
    this.totals.push(total)
    this.units.push(unit)
  }
}

it('are the same as the list gives, entry by entry', async () => {
  const r = rig(many(1400))
  const ftp = await download(r)
  const list = await new ParamList(r.gcs, VEHICLE, ParamEncoding.CCast, { quietMs: 300 }).run()
  r.gcs.close()
  expect(`${ftp.source} ${ftp.complete} ${ftp.count} ${ftp.missing.length}`).toBe('ftp true 1400 0')
  expect(ftp.fallback ?? null).toBeNull()
  expect(list.complete).toBe(true)
  expect(ftp.params.length).toBe(list.params.length)
  expect(ftp.params.map(shown)).toEqual(list.params.map(shown))
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('report monotonic progress, with the vehicle\'s estimate as the total', async () => {
  const r = rig(many(3000))
  const seen = new Seen()
  const got = await download(r, FAST, seen.progress)
  r.gcs.close()
  expect(got.source).toBe('ftp')
  expect(seen.units[0]).toBe('bytes')
  expect(seen.received.length > 1).toBe(true)
  expect(seen.received.every((b, i) => i === 0 || b >= nth(seen.received, i - 1))).toBe(true)
  expect(seen.totals[0]).toBe(3000 * 12)
})

it('carry the firmware defaults when asked', async () => {
  const params = defaultSimParams()
  const third = nth(params, 3)
  params[3] = { id: third.id, value: third.value, firmwareDefault: TypedParamValue.int(1, MavParamType.INT8) }
  const r = rig(params)
  const plain = await new ParamFtp(r.gcs, VEHICLE, FAST).run()
  const withDefaults = await new ParamFtp(r.gcs, VEHICLE, fastWith({ withDefaults: true })).run()
  r.gcs.close()
  expect(plain.defaults.length).toBe(0)
  expect([plain.defaultsKnown, withDefaults.defaultsKnown]).toEqual([false, true])
  expect(withDefaults.defaults.length).toBe(1)
  expect(nth(withDefaults.defaults, 0).index).toBe(3)
  expect(showParam(nth(withDefaults.defaults, 0).value)).toBe('1')
  expect(withDefaults.params.length).toBe(plain.params.length)
})

it('are complete over a link that loses 10% of the packets', async () => {
  const r = rig(many(1400))
  r.sim.ftpLoss = 10
  const got = await download(r)
  const list = await new ParamList(r.gcs, VEHICLE, ParamEncoding.CCast, { quietMs: 300 }).run()
  r.gcs.close()
  expect(got.source).toBe('ftp')
  expect(got.params.map(shown).join(',')).toBe(list.params.map(shown).join(','))
})

it('refuse a file that names a parameter twice', async () => {
  const params = many(20)
  params[7] = { id: nth(params, 2).id, value: nth(params, 7).value }
  const r = rig(params)
  const got = await download(r)
  r.gcs.close()
  // The file names one twice: no FTP list is trusted, the list path answers.
  expect(`${got.source} ${got.fallback}`).toBe('list protocol')
  const r2 = rig(params)
  expect(await ftpCodeOf(() => new ParamFtp(r2.gcs, VEHICLE, FAST).run())).toBe('FTP_PROTOCOL')
  r2.gcs.close()
})

/**
 * How a download goes from a vehicle in this FTP mode, as "source fallback complete count".
 *
 * @param mode the mode
 * @returns the line
 */
async function fallbackFor(mode: string): Promise<string> {
  const r = rig(many(200))
  r.sim.ftpMode = mode
  const got = await download(r)
  r.gcs.close()

  return `${got.source} ${got.fallback} ${got.complete} ${got.count}`
}

it('falls back to the list, reason unsupported, when the vehicle refuses the file', async () => {
  expect(await fallbackFor('unsupported')).toBe('list unsupported true 200')
})

it('falls back to the list, reason timeout, when the vehicle never answers', async () => {
  expect(await fallbackFor('silent')).toBe('list timeout true 200')
})

it('falls back to the list, reason protocol, on a corrupt file', async () => {
  expect(await fallbackFor('corrupt')).toBe('list protocol true 200')
})

it('falls back to the list, reason incomplete, on a file that holds fewer than the vehicle has', async () => {
  expect(await fallbackFor('incomplete')).toBe('list incomplete true 200')
})

it('uses the list without one FTP packet when the vehicle does not have the capability', async () => {
  const r = rig(many(200))
  r.sim.ftp = false
  const got = await download(r)
  r.gcs.close()
  expect(`${got.source} ${got.fallback} ${got.count}`).toBe('list unsupported 200')
  // Not one FTP packet went out.
  expect(ftpRequests(r)).toBe(0)
})

it('takes the capabilities from the caller, and does not ask for them', async () => {
  const r = rig(many(100))
  const got = await download(r, fastWith({ capabilities: 0 }))
  r.gcs.close()
  expect(`${got.source} ${got.fallback} ${got.count}`).toBe('list unsupported 100')
  expect(ftpRequests(r)).toBe(0)
})

it('reports the progress of the list too, in parameters', async () => {
  const r = rig(many(300))
  r.sim.ftpMode = 'unsupported'
  const seen = new Seen()
  const got = await download(r, FAST, seen.progress)
  r.gcs.close()
  expect(got.source).toBe('list')
  expect(got.defaultsKnown).toBe(false)
  // One call for each parameter that arrived, counting up to the count the vehicle gives, in parameters.
  expect(seen.received.length).toBe(300)
  expect(seen.received.every((b, i) => i === 0 || b === nth(seen.received, i - 1) + 1)).toBe(true)
  expect(seen.received[299]).toBe(300)
  expect(seen.totals[0]).toBe(300)
  expect(seen.units[0]).toBe('parameters')
  expect(seen.units[299]).toBe('parameters')
})

it('refuses a file over the maximum size it was given, and falls back to the list', async () => {
  const r = rig(many(400))
  const small = fastWith({ maxBytes: 1000 })
  // A file over the maximum is refused as nonsense: the download falls back to the list, saying so.
  const got = await download(r, small)
  expect(`${got.source} ${got.fallback} ${got.count}`).toBe('list protocol 400')
  expect(await ftpCodeOf(() => new ParamFtp(r.gcs, VEHICLE, small).run())).toBe('FTP_PROTOCOL')
  r.gcs.close()
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('falls back to the list from a vehicle that never ends the file, in time', async () => {
  const r = rig(many(60))
  r.sim.ftpMode = 'endless'
  const started = Date.now()
  // Distinct chunks for ever: far bigger than the 720 bytes it said (so refused as nonsense) or past the time given.
  const got = await download(r, fastWith({ deadlineMs: 400 }))
  r.gcs.close()
  expect(got.source).toBe('list')
  expect(['protocol', 'timeout']).toContain(got.fallback)
  expect(got.count).toBe(60)
  expect(Date.now() - started < 10000).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('uses the list when asked to, and gives the error of a forced FTP', async () => {
  const r = rig(many(100))
  const byList = await download(r, fastWith({ method: 'list' }))
  expect(`${byList.source} ${byList.fallback} ${byList.count}`).toBe('list disabled 100')
  expect(ftpRequests(r)).toBe(0)
  // A forced FTP that fails is the error: no fallback.
  r.sim.ftpMode = 'unsupported'
  expect(await ftpCodeOf(() => download(r, fastWith({ method: 'ftp' })))).toBe('FTP_ERRNO')
  r.gcs.close()
})

it('is cancelled for good, not retried by the list, and ends the FTP session', async () => {
  const r = rig(many(3000))
  const ac = new AbortController()
  const requests = listRequests(r)
  const progress: DownloadProgress = received => {
    if (received > 5000 && !ac.signal.aborted) {
      ac.abort()
    }
  }
  const e = await failure(() => download(r, fastWith({ signal: ac.signal }), progress))
  expect(e instanceof MavLinkError && e.code).toBe('ABORTED')
  await delay(100)
  const requestsAfter = ftpRequests(r)
  r.gcs.close()
  expect(ac.signal.aborted).toBe(true)
  // The terminate went out, the session is closed, and the list was never asked for.
  expect(requests.count).toBe(0)
  expect(r.sim.openFtpSessions()).toBe(0)
  expect(nth(r.sim.ftpLog, requestsAfter - 1).startsWith('1 ')).toBe(true)
})

it('is cancelled before it starts', async () => {
  const r = rig(many(100))
  const ac = new AbortController()
  ac.abort()
  const e = await failure(() => download(r, fastWith({ signal: ac.signal })))
  expect(e.message.includes('cancelled')).toBe(true)
  r.gcs.close()
})

it('names why FTP failed in words', () => {
  expect(fallbackOf(new FtpError('FTP_TIMEOUT', 'x'))).toBe('timeout')
  expect(fallbackOf(new FtpError('FTP_INCOMPLETE', 'x'))).toBe('incomplete')
  // "unsupported" is for a vehicle that has no such file (the application may remember it for the connection)...
  expect(fallbackOf(new FtpError('FTP_NOT_FOUND', 'x'))).toBe('unsupported')
  expect(fallbackOf(new FtpError('FTP_PROTECTED', 'x'))).toBe('unsupported')
  expect(fallbackOf(new FtpError('FTP_ERRNO', 'x', 2))).toBe('unsupported')
  // ...a vehicle with no session free is busy, which is a timeout's kind of reason, not a missing file...
  expect(fallbackOf(new FtpError('FTP_NO_SESSIONS', 'x'))).toBe('timeout')
  // ...and an error of one read (EINVAL, EIO), or any other refusal, is not a reason to give FTP up.
  expect(fallbackOf(new FtpError('FTP_ERRNO', 'x', 22))).toBe('protocol')
  expect(fallbackOf(new FtpError('FTP_ERRNO', 'x', 5))).toBe('protocol')
  expect(fallbackOf(new FtpError('FTP_FAILED', 'x'))).toBe('protocol')
  expect(fallbackOf(new FtpError('FTP_PROTOCOL', 'x'))).toBe('protocol')
  expect(fallbackOf(new FtpError('FTP_EOF', 'x'))).toBe('protocol')
})

it('reads the FTP capability from the low 32 bits only, whatever the top ones are', () => {
  // The whole u64 does not fit an int: only the low 32 bits are converted, so no pattern of the top bits panics.
  const all = (1n << 63n) | 0x7FFF_FFFF_FFFF_FFFFn
  const ftp = BigInt(MavProtocolCapability.FTP)
  expect(hasFtpBit(all)).toBe(true)
  expect(hasFtpBit(1n << 63n)).toBe(false)
  expect(hasFtpBit((1n << 63n) | ftp)).toBe(true)
  expect(hasFtpBit(ftp)).toBe(true)
  expect(hasFtpBit(0n)).toBe(false)
  expect(hasFtpBit(1n << 32n)).toBe(false)
})

it('falls back as a timeout, not as unsupported, for a vehicle with no session free', async () => {
  const r = rig(many(100))
  // Every session is taken: the open fails with no session free, after a reset and a second try.
  r.sim.ftpMode = 'busy'
  const got = await download(r)
  r.gcs.close()
  expect(`${got.source} ${got.fallback} ${got.count}`).toBe('list timeout 100')
})

it('falls back as a protocol error, not as unsupported, for the error of one read', async () => {
  const r = rig(many(100))
  // A read size the file refuses (EINVAL): the first read fixes it, the next differs, as a client bug would show.
  r.sim.ftpMode = 'einval'
  const got = await download(r)
  r.gcs.close()
  expect(`${got.source} ${got.fallback} ${got.count}`).toBe('list protocol 100')
})

it('refuses a file with more entries than the vehicle has as nonsense, not as incomplete', async () => {
  const r = rig(many(1))
  const entries: PackedParam[] = Array.from({ length: 3 }, (_, i) => ({
    name: `P${i}`,
    value: TypedParamValue.int(i, MavParamType.INT32),
  }))
  // The header says the vehicle has 1 parameter, the file holds 3.
  r.sim.ftpFile = encodeParamPack(entries, 1)
  expect(await ftpCodeOf(() => new ParamFtp(r.gcs, VEHICLE, FAST).run())).toBe('FTP_PROTOCOL')
  r.gcs.close()
})

it('does not try the list when the progress callback threw', async () => {
  const r = rig(many(300))
  const requests = listRequests(r)
  const counter = { calls: 0 }
  const progress: DownloadProgress = () => {
    counter.calls++
    throw new Error('the callback broke')
  }
  expect(await ftpCodeOf(() => download(r, FAST, progress))).toBe('FTP_CALLBACK')
  const { calls } = counter
  await delay(50)
  r.gcs.close()
  // The list was not tried (it would have called the callback again), and the FTP session is closed.
  expect(requests.count).toBe(0)
  expect(calls >= 1).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('ends the list too with what the progress callback threw', async () => {
  const r = rig(many(300))
  const progress: DownloadProgress = () => {
    throw new Error('the callback broke')
  }
  const e = await failure(() => download(r, fastWith({ method: 'list' }), progress))
  expect(e.message).toBe('the callback broke')
  r.gcs.close()
})
