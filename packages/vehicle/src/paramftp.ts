// The parameters of a vehicle by MAVLink FTP: the packed parameter file `@PARAM/param.pck`, read with bursts
// (`readFile`) and decoded, in seconds where the PARAM_REQUEST_LIST stream takes tens of them. `ParamDownload` is the one
// entry point for an application: it uses FTP where the vehicle has it, and the list where it does not or where FTP
// fails, and says which it used and why (`source`, `fallback`). A user's cancel is never turned into a retry by the other
// path.
import { MavLinkError, MavProtocolCapability, type MavLinkConnection } from '@flight-deck/mavlink'
import { FtpClient, FtpError, type FtpOptions } from './ftp'
import { DEFAULT_DEADLINE_MS, MAX_FILE_BYTES, readFile } from './ftpread'
import {
  AutopilotVersionRead, type Param, ParamList, type ParamListResult, type ParamOptions, type Target,
} from './operations'
import { type ParamPack, ParamPackError, decodeParamPack } from './parampack'
import type { ParamEncoding } from './params'

/** How many times the size the vehicle gives for its parameter file the file may be (its size is an estimate). */
const FILE_SIZE_SLACK = 4

/** The path of the vehicle's packed parameter file. */
export const PARAM_PACK_PATH = '@PARAM/param.pck'

/** A parameter download, by whichever way. The first four fields are those of `ParamListResult`. */
export interface ParamDownloadResult {
  /** By index. */
  params: Param[]
  /** How many the vehicle says it has. */
  count: number
  /** Indexes that never arrived. */
  missing: number[]
  /** Whether every parameter arrived. */
  complete: boolean
  /** `ftp` (the packed parameter file) or `list` (PARAM_REQUEST_LIST). */
  source: string
  /**
   * Why FTP was not used, when `source` is `list`: `unsupported` (no capability, or the vehicle refuses the file),
   * `timeout`, `protocol` (answers that make no sense, a corrupt file), `incomplete` (the file did not hold every
   * parameter), `disabled` (the caller asked for the list).
   */
  fallback?: string
  /** How long it took (ms). */
  elapsedMs: number
  /**
   * The firmware default of the parameters that have one that differs, in the order of the list (`index` as in
   * `params`), when they were asked for and the vehicle has them. Empty otherwise.
   */
  defaults: Param[]
  /**
   * Whether the defaults are known: the vehicle sent the file with its defaults (a parameter without one in `defaults` is at
   * its default). False for the list, and for a vehicle that ignored the asking.
   */
  defaultsKnown: boolean
}

/** How a parameter download works. */
export interface ParamDownloadOptions {
  /**
   * `auto` (default): FTP where the vehicle has it, else the list. `ftp`: FTP only, its failure is the error. `list`: the
   * list.
   */
  method?: string
  /** Ask for the firmware defaults (FTP only). */
  withDefaults?: boolean
  /**
   * The vehicle's capabilities (the low 32 bits of AUTOPILOT_VERSION.capabilities) when the caller has them already; else
   * they are asked for.
   */
  capabilities?: number
  /** How long to wait for one reply (default 1000 ms): for FTP and the list. */
  timeoutMs?: number
  /** How many times to ask again (default 3): for FTP and the list. */
  retries?: number
  /** How long a quiet link means the list is over (default 1000 ms). */
  quietMs?: number
  /** How long a burst may be silent (default 250 ms). */
  silenceMs?: number
  /**
   * The most the parameter file may hold in bytes (default `MAX_FILE_BYTES`, 16 MB): a vehicle that goes on past it is
   * refused. (Over a file of four times the size the vehicle gave, at least 256 kB, it is refused sooner.)
   */
  maxBytes?: number
  /**
   * The most the download by file transfer may take (default 120 s; 0: no limit): after it, `FTP_TIMEOUT`, and the list
   * is used.
   */
  deadlineMs?: number
  /** Cancels the download: it fails with an `ABORTED` MavLinkError, whichever way it is going. */
  signal?: AbortSignal | null
}

/** Told what has arrived: `received` of `total`, in `unit` (`bytes` or `parameters`). */
export type DownloadProgress = (received: number, total: number, unit: string) => void

/** ENOENT: the vehicle has no such file (its parameter file is not there, or FTP is off). */
const ENOENT = 2

/**
 * Whether a failure of FTP says the vehicle does not have the parameter file: "no such file", ENOENT, a protected file.
 * Only that is "unsupported", which the application may remember for the whole connection.
 *
 * @param e the failure
 * @returns true when it does
 */
function missingFile(e: FtpError): boolean {
  return ['FTP_NOT_FOUND', 'FTP_PROTECTED'].includes(e.code) || (e.code === 'FTP_ERRNO' && e.errno === ENOENT)
}

/**
 * Whether AUTOPILOT_VERSION's capabilities (a u64, any bits) have the FTP bit.
 *
 * @param capabilities the capabilities
 * @returns true when they have
 */
export function hasFtpBit(capabilities: bigint): boolean {
  return (capabilities & BigInt(MavProtocolCapability.FTP)) !== 0n
}

/**
 * The words for why a failure of FTP means the list is used: `unsupported` (the vehicle has no such file), `timeout` (no
 * answer, or no session free: it is busy, try again), `incomplete` (too few parameters), else `protocol` (an answer that
 * makes no sense, or an error of one read such as EINVAL or EIO: not a reason to give FTP up for good).
 *
 * @param e the failure
 * @returns the words
 */
export function fallbackOf(e: FtpError): string {
  if (['FTP_TIMEOUT', 'FTP_NO_SESSIONS'].includes(e.code)) {
    return 'timeout'
  }
  if (e.code === 'FTP_INCOMPLETE') {
    return 'incomplete'
  }

  return missingFile(e) ? 'unsupported' : 'protocol'
}

/**
 * The parameters in a decoded file, as the list gives them, or why the file is no good.
 *
 * @param pack the file
 * @returns the parameters
 */
function paramsOf(pack: ParamPack): Param[] {
  const seen = new Set<string>()

  return pack.params.map((p, index) => {
    if (seen.has(p.name)) {
      throw new FtpError('FTP_PROTOCOL', `the parameter file names ${p.name} twice`)
    }
    seen.add(p.name)

    return { id: p.name, index, value: p.value }
  })
}

/**
 * The firmware defaults in a decoded file.
 *
 * @param pack the file
 * @returns the defaults, with the index of their parameter
 */
function defaultsOf(pack: ParamPack): Param[] {
  return pack.params.flatMap((p, index) => (p.firmwareDefault ? [{ id: p.name, index, value: p.firmwareDefault }] : []))
}

/**
 * The options given, without those that weren't.
 *
 * @param o the options
 * @param keys the ones wanted
 * @returns those of them that were given
 */
function given<K extends keyof ParamDownloadOptions>(o: ParamDownloadOptions, keys: K[]): Pick<ParamDownloadOptions, K> {
  return Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]])) as Pick<ParamDownloadOptions, K>
}

/**
 * The FTP client's options out of a download's.
 *
 * @param o the download's options
 * @returns the client's
 */
function ftpOptionsOf(o: ParamDownloadOptions): FtpOptions {
  return given(o, ['timeoutMs', 'retries', 'signal'])
}

/**
 * Decodes the parameter file: fewer entries than the header says is a file that was cut short (`FTP_INCOMPLETE`); more,
 * or anything else, is a file that is wrong (`FTP_PROTOCOL`).
 *
 * @param data the file
 * @returns the decoded file
 */
function decodeFile(data: Uint8Array): ParamPack {
  try {
    return decodeParamPack(data)
  } catch (error) {
    if (!(error instanceof ParamPackError)) {
      throw error
    }
    const code = error.code === 'COUNT_MISMATCH' ? 'FTP_INCOMPLETE' : 'FTP_PROTOCOL'
    throw new FtpError(code, `the parameter file: ${error.message}`)
  }
}

/**
 * Checks that the file holds as many parameters as the vehicle has.
 *
 * @param pack the file
 */
function checkCount(pack: ParamPack): void {
  if (pack.params.length < pack.total) {
    throw new FtpError('FTP_INCOMPLETE', `the parameter file holds ${pack.params.length} of the ${pack.total} parameters`)
  }
  if (pack.params.length > pack.total) {
    const text = `the parameter file holds ${pack.params.length}, more than the ${pack.total} the vehicle has`
    throw new FtpError('FTP_PROTOCOL', text)
  }
}

/**
 * Does nothing (the default progress callback).
 *
 * @returns nothing
 */
const ignore: DownloadProgress = () => undefined

/**
 * Downloads the parameters by FTP, or fails: whatever is short of every parameter (the file's header says how many there
 * are, and its entries have to be that many) is an `FtpError` and never a partial list.
 */
export class ParamFtp {
  /**
   * A download.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how it works
   */
  constructor(readonly conn: MavLinkConnection, readonly target: Target, readonly options: ParamDownloadOptions = {}) {}

  /**
   * Downloads. `progress(received, total, "bytes")` is called as the file arrives. Both are bytes, and `total` is the
   * vehicle's estimate (12 bytes a parameter) of the size of the file: the file can be bigger than that, so `received`
   * can pass `total` (clamp it to show a percentage). Errors: `FTP_ABORTED`, `FTP_TIMEOUT`, `FTP_NOT_FOUND` ... (what
   * the vehicle says), `FTP_PROTOCOL` (nonsense: a corrupt file, a name twice, more entries than the header says),
   * `FTP_INCOMPLETE` (fewer parameters than the vehicle says it has) and `FTP_CALLBACK` (the `progress` callback threw).
   *
   * @param progress told what has arrived
   * @returns the parameters
   */
  async run(progress: DownloadProgress = ignore): Promise<ParamDownloadResult> {
    const started = Date.now()
    const o = { silenceMs: 250, maxBytes: MAX_FILE_BYTES, deadlineMs: DEFAULT_DEADLINE_MS, withDefaults: false, ...this.options }
    const client = new FtpClient(this.conn, this.target, ftpOptionsOf(o))
    const path = o.withDefaults ? `${PARAM_PACK_PATH}?withdefaults=1` : PARAM_PACK_PATH
    const file = await readFile(client, path, {
      progress: (received, total) => progress(received, total, 'bytes'),
      silenceMs: o.silenceMs,
      maxBytes: o.maxBytes,
      deadlineMs: o.deadlineMs,
      // The size the vehicle gives for its parameter file is an estimate (12 bytes a parameter): a file four times bigger is
      // not that file.
      estimateFactor: FILE_SIZE_SLACK,
    })
    const pack = decodeFile(file.data)
    checkCount(pack)
    const params = paramsOf(pack)

    const elapsedMs = Date.now() - started

    const defaults = { defaults: defaultsOf(pack), defaultsKnown: o.withDefaults && pack.withDefaults }

    return { params, count: params.length, missing: [], complete: true, source: 'ftp', elapsedMs, ...defaults }
  }
}

/**
 * A list download as a parameter download.
 *
 * @param r the list
 * @param fallback why the list was used
 * @param elapsedMs how long it took
 * @returns the download
 */
function listResult(r: ParamListResult, fallback: string, elapsedMs: number): ParamDownloadResult {
  const { params, count, missing, complete } = r

  return { params, count, missing, complete, source: 'list', fallback, elapsedMs, defaults: [], defaultsKnown: false }
}

/**
 * Whether FTP was forced (it has no fallback), or a callback threw (it is the caller's: the list would call it again).
 *
 * @param error the failure
 * @param method the method asked for
 * @returns true when the list is not to be tried
 */
function noFallback(error: FtpError, method: string): boolean {
  return method === 'ftp' || error.code === 'FTP_CALLBACK'
}

/**
 * Whether a failure of FTP is the end of the download: a cancel (as an `ABORTED` MavLinkError), a forced FTP (it has no
 * fallback), a callback that threw (it is the caller's: the list would call it again), anything that isn't an FtpError.
 *
 * @param error the failure
 * @param method the method asked for
 * @returns the FtpError, when the list is to be tried
 */
function fallbackError(error: unknown, method: string): FtpError {
  if (!(error instanceof FtpError)) {
    throw error
  }
  if (error.code === 'FTP_ABORTED') {
    throw new MavLinkError('ABORTED', 'the parameter list: cancelled')
  }
  if (noFallback(error, method)) {
    throw error
  }

  return error
}

/** The one way an application downloads the parameters: FTP where the vehicle has it and it works, else the list. */
export class ParamDownload {
  /**
   * A download.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param encoding how it encodes integers
   * @param options how it works
   */
  constructor(
    readonly conn: MavLinkConnection,
    readonly target: Target,
    readonly encoding: ParamEncoding,
    readonly options: ParamDownloadOptions = {},
  ) {}

  /**
   * Whether the vehicle says it has FTP: the capabilities given, else AUTOPILOT_VERSION asked for.
   *
   * @returns true when it has
   */
  private async hasFtp(): Promise<boolean> {
    const known = this.options.capabilities
    if (known !== undefined) {
      return (known & MavProtocolCapability.FTP) !== 0
    }
    const v = await new AutopilotVersionRead(this.conn, this.target, ftpOptionsOf(this.options)).run()

    return v !== null && hasFtpBit(v.capabilities)
  }

  /**
   * Downloads with the list.
   *
   * @param fallback why
   * @param started when the download started (ms since 1970)
   * @param progress told what has arrived
   * @returns the parameters
   */
  private async list(fallback: string, started: number, progress: DownloadProgress): Promise<ParamDownloadResult> {
    // ArduPilot holds back both the file transfer and the list, on every link, while any radio it has says its buffer is nearly
    // full (GCS_MAVLINK::last_txbuf_is_greater); a list asked for then also slows the telemetry until it is sent. Parameters
    // read by index are not held back, so a file transfer that was silent is followed by those.
    const byIndex = fallback === 'timeout'
    const listOptions: ParamOptions = { ...given(this.options, ['quietMs', 'timeoutMs', 'retries', 'signal']), byIndex }
    const op = new ParamList(this.conn, this.target, this.encoding, listOptions)
    op.progress = (received, count) => progress(received, count, 'parameters')
    const r = await op.run()

    return listResult(r, fallback, Date.now() - started)
  }

  /**
   * Why the list is to be used at once, if it is: `disabled` (asked for), `unsupported` (no FTP).
   *
   * @param method the method asked for
   * @returns the reason, or null to try FTP
   */
  private async listReason(method: string): Promise<string | null> {
    if (method === 'list') {
      return 'disabled'
    }

    return method === 'auto' && !(await this.hasFtp()) ? 'unsupported' : null
  }

  /**
   * Downloads by FTP, and with the list when FTP fails in a way that allows it.
   *
   * @param method the method asked for
   * @param started when the download started (ms since 1970)
   * @param progress told what has arrived
   * @returns the parameters
   */
  private async viaFtp(method: string, started: number, progress: DownloadProgress): Promise<ParamDownloadResult> {
    try {
      return await new ParamFtp(this.conn, this.target, this.options).run(progress)
    } catch (error) {
      return this.list(fallbackOf(fallbackError(error, method)), started, progress)
    }
  }

  /**
   * Downloads the parameters. `progress(received, total, unit)` is called as data arrives: `unit` is `bytes` for the file
   * (`total` an estimate) and `parameters` for the list (`total` is the count the vehicle gives); only the ratio is
   * comparable, and after a fallback it starts again from 0 in the new unit. A cancel is an `ABORTED` MavLinkError from
   * whichever way was running, and no other way is tried after it. (`received` can pass `total` for the file, whose size
   * is an estimate: clamp it to show a percentage.) A `progress` that throws ends the download with that error
   * (`FTP_CALLBACK` for the file): it is not a failure of FTP, so the list is not tried.
   *
   * @param progress told what has arrived
   * @returns the parameters
   */
  async run(progress: DownloadProgress = ignore): Promise<ParamDownloadResult> {
    const started = Date.now()
    const method = this.options.method ?? 'auto'
    const reason = await this.listReason(method)

    return reason === null ? this.viaFtp(method, started, progress) : this.list(reason, started, progress)
  }
}
