// The logs on the vehicle (Mission Planner's "Download DataFlash Log Via Mavlink"): listed, downloaded and erased by MAVLink's
// log protocol, one thing at a time, and never while the vehicle is armed.
import type { ControlOutcome, FtpData, LogProgress, VehicleLogList } from '@flight-deck/contract'
import { LogProtocolClient, LogProtocolError } from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { DONE, refusal } from './outcomes'

/** A refusal. */
type Refused = Extract<ControlOutcome, { ok: false }>

/** How often it is told how far a download is (ms). */
const TELL_MS = 200

/**
 * Puts the parts of a file together.
 *
 * @param parts the parts
 * @returns the file
 */
function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }

  return all
}

/**
 * What came of something, or why it failed.
 *
 * @param work it
 * @returns what came of it
 */
async function guarded<T>(work: Promise<T>): Promise<T | Refused> {
  try {
    return await work
  } catch (error) {
    if (error instanceof LogProtocolError) {
      const reason = error.code === 'LOG_ABORTED' ? 'stopped' : 'failed'

      return refusal(`logs.reason.${reason}`, { why: error.message }) as Refused
    }
    throw error
  }
}

/** The logs. */
export class VehicleLogs {
  private stopper: AbortController | null = null
  private toldAt = 0

  /**
   * The logs.
   *
   * @param link the link to the vehicle
   * @param tell hears how far a download is, and null once it is over
   */
  constructor(private readonly link: CalibrationLink, private readonly tell: (progress: LogProgress | null) => void) {}

  /**
   * Lists them.
   *
   * @returns the logs, or why not
   */
  list(): Promise<VehicleLogList> {
    return this.during<VehicleLogList>(async client => {
      const logs = await client.list()

      return { ok: true, logs: logs.map(({ id, size, timeUtc }) => ({ id, size, time: timeUtc })) }
    })
  }

  /**
   * Downloads one.
   *
   * @param id the log
   * @param size how big it is
   * @returns what it holds, or why not
   */
  download(id: number, size: number): Promise<FtpData> {
    return this.during<FtpData>(async client => {
      const parts: Uint8Array[] = []
      await client.download(id, {
        write: bytes => {
          parts.push(bytes.slice())

          return Promise.resolve()
        },
      }, { expectedSize: size, progress: bytes => this.progress({ id, bytes, size }) })

      return { ok: true, data: joined(parts) }
    })
  }

  /**
   * Erases all of them.
   *
   * @returns how it went
   */
  erase(): Promise<ControlOutcome> {
    return this.during<ControlOutcome>(async client => (await client.erase() === 0 ? DONE : refusal('logs.reason.notErased')))
  }

  /**
   * Stops what is done with them.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    this.stopper?.abort()

    return DONE
  }

  /**
   * Tells how far a download is, not too often.
   *
   * @param progress how far
   */
  private progress(progress: LogProgress): void {
    if (Date.now() - this.toldAt >= TELL_MS) {
      this.toldAt = Date.now()
      this.tell(progress)
    }
  }

  /**
   * Why nothing can be done with the logs now.
   *
   * @returns the reason, or null
   */
  private reason(): string | null {
    if (this.link.vehicle().heartbeat?.armed !== false) {
      return 'logs.reason.armed'
    }

    return this.stopper === null ? null : 'logs.reason.busy'
  }

  /**
   * Does something with the logs.
   *
   * @param work what
   * @returns what came of it
   */
  private async during<T>(work: (client: LogProtocolClient) => Promise<T>): Promise<T | Refused> {
    const at = this.link.connection()
    const reason = at === null ? 'vehicle.notConnected' : this.reason()
    if (at === null || reason !== null) {
      return refusal(reason!) as Refused
    }
    const stopper = new AbortController()
    this.stopper = stopper
    const unhook = at.conn.onClose(() => {
      stopper.abort()

      return Promise.resolve()
    })
    const result = await guarded(work(new LogProtocolClient(at.conn, at.target, { signal: stopper.signal })))
    unhook()
    this.stopper = null
    this.tell(null)

    return result
  }
}
