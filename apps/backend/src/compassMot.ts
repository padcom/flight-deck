// The compass/motor calibration (Mission Planner's Compass/Motor Calib): how much the motors' currents disturb the compass.
// While it runs ArduCopter has the motors armed, the throttle stick goes straight to them, and it listens for one thing alone: a
// COMMAND_ACK, which ends it. So the stop is sent until the vehicle has gone quiet; also when the link is closed, when the start
// was not answered (it may be running), and after a few minutes.
import type { CompassMotState, ControlOutcome } from '@flight-deck/contract'
import { CommandAck, CompassMotStatus, MavCmd, type MavLinkConnection, MavResult, delay } from '@flight-deck/mavlink'
import { CommandCall, type Target } from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

/** How long it waits (ms). */
export interface CompassMotWaits {
  /** For the answer to the start. */
  answer: number
  /** Between two stops. */
  between: number
  /** Without a status, until it is taken to be over. */
  quiet: number
  /** In all, for the stop. */
  stop: number
  /** Until it is stopped by itself. */
  most: number
}

const WAITS: CompassMotWaits = { answer: 5000, between: 250, quiet: 2000, stop: 10_000, most: 180_000 }

/** Not running. */
const IDLE: CompassMotState = { phase: 'idle', samples: [], compensation: null }

/** The most samples kept. */
const MOST_SAMPLES = 2000

/** A calibration that may be running. */
interface Run {
  conn: MavLinkConnection
  target: Target
  listener: number
  unhook: () => void
  timer: NodeJS.Timeout
  heardAt: number
}

/** The calibration. */
export class CompassMot {
  private now: CompassMotState = IDLE
  private run: Run | null = null
  private stopping: Promise<ControlOutcome> | null = null

  /**
   * The calibration.
   *
   * @param link the link
   * @param tell hears how it goes
   * @param waits how long it waits
   */
  constructor(
    private readonly link: CalibrationLink,
    private readonly tell: (state: CompassMotState) => void,
    private readonly waits: CompassMotWaits = WAITS,
  ) {}

  /**
   * How it goes.
   *
   * @returns the state
   */
  state(): CompassMotState {
    return this.now
  }

  /**
   * Changes the state and tells it.
   *
   * @param change what changes
   */
  private set(change: Partial<CompassMotState>): void {
    this.now = { ...this.now, ...change }
    this.tell(this.now)
  }

  /**
   * Why it cannot start.
   *
   * @returns the refusal, or null when it can
   */
  private objection(): ControlOutcome | null {
    const { heartbeat } = this.link.vehicle()
    if (this.run !== null) {
      return refusal('cal.reason.busy')
    }
    if (heartbeat === null) {
      return refusal('vehicle.notConnected')
    }

    return heartbeat.armed ? refusal('cal.reason.armed') : null
  }

  /**
   * Starts: the motors are armed.
   *
   * @returns how the vehicle answered
   */
  async start(): Promise<ControlOutcome> {
    const no = this.objection()
    const at = this.link.connection()
    if (no !== null || at === null) {
      return no ?? refusal('vehicle.notConnected')
    }
    this.begin(at.conn, at.target)
    // Sent once: a second start is refused by one that runs, which would look like a refusal of it.
    const call = new CommandCall(at.conn, at.target, { timeoutMs: this.waits.answer, retries: 0 })
    const result = await answerOf(() => call.run(MavCmd.PREFLIGHT_CALIBRATION, [0, 0, 0, 0, 0, 1]))

    return this.started(result)
  }

  /**
   * Takes the answer to the start.
   *
   * @param result the answer, or null for none
   * @returns the outcome
   */
  private async started(result: number | null): Promise<ControlOutcome> {
    if (result === MavResult.ACCEPTED) {
      this.set({ phase: this.now.phase === 'starting' ? 'running' : this.now.phase })
    } else if (result === null) {
      await this.stop()
    } else {
      this.end('idle')
    }

    return outcomeOfResult(result)
  }

  /**
   * Follows the calibration that starts.
   *
   * @param conn the connection
   * @param target the vehicle
   */
  private begin(conn: MavLinkConnection, target: Target): void {
    const listener = conn.on(({ packet, message }) => {
      if (message instanceof CompassMotStatus && packet.header.sysid === target.system) {
        this.heard(message)
      }
    })
    const timer = setTimeout(() => void this.stop(), this.waits.most)
    const unhook = conn.onClose(() => this.release(conn))
    this.run = { conn, target, listener, unhook, timer, heardAt: Date.now() }
    this.now = IDLE
    this.set({ phase: 'starting' })
  }

  /**
   * Takes a status.
   *
   * @param status the status
   */
  private heard(status: CompassMotStatus): void {
    const { throttle, current, interference, CompensationX: x, CompensationY: y, CompensationZ: z } = status
    const samples = [...this.now.samples, { throttle: throttle / 10, current, interference }].slice(-MOST_SAMPLES)

    if (this.run !== null) {
      this.run.heardAt = Date.now()
      this.set({ phase: this.now.phase === 'starting' ? 'running' : this.now.phase, samples, compensation: [x, y, z] })
    }
  }

  /**
   * Sends the one thing that ends it.
   *
   * @param conn the connection
   * @param target the vehicle
   */
  private async sendStop(conn: MavLinkConnection, target: Target): Promise<void> {
    await conn.send(Object.assign(new CommandAck(), {
      command: 0, result: 1, targetSystem: target.system, targetComponent: target.component,
    })).catch(() => undefined)
  }

  /**
   * The link is closing: the stop goes out before it does.
   *
   * @param conn the connection
   */
  private async release(conn: MavLinkConnection): Promise<void> {
    const target = this.run?.target

    for (let i = 0; i < 3 && target !== undefined; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- said more than once, as it may be lost
      await this.sendStop(conn, target)
      // eslint-disable-next-line no-await-in-loop -- a little apart
      await delay(this.waits.between / 5)
    }
    this.end('done')
  }

  /**
   * Stops it.
   *
   * @returns whether the vehicle went quiet
   */
  stop(): Promise<ControlOutcome> {
    this.stopping ??= this.stopOnce()

    return this.stopping
  }

  /**
   * Stops it, one stop at a time.
   *
   * @returns whether the vehicle went quiet
   */
  private async stopOnce(): Promise<ControlOutcome> {
    try {
      return await this.stopNow()
    } finally {
      this.stopping = null
    }
  }

  /**
   * Sends the stop until the vehicle has gone quiet.
   *
   * @returns whether it has
   */
  private async stopNow(): Promise<ControlOutcome> {
    const { run } = this
    const begun = Date.now()
    if (run === null) {
      await Promise.resolve()

      return DONE
    }
    this.set({ phase: 'stopping' })
    run.heardAt = begun

    while (Date.now() - begun < this.waits.stop && Date.now() - run.heardAt < this.waits.quiet) {
      // eslint-disable-next-line no-await-in-loop -- until it is heard
      await this.sendStop(run.conn, run.target)
      // eslint-disable-next-line no-await-in-loop -- until it is heard
      await delay(this.waits.between)
    }

    return this.stopped(run)
  }

  /**
   * Ends a stop.
   *
   * @param run the calibration
   * @returns done when the vehicle has gone quiet
   */
  private stopped(run: Run): ControlOutcome {
    if (Date.now() - run.heardAt >= this.waits.quiet) {
      this.end('done')

      return DONE
    }
    this.set({ phase: 'running' })

    return refusal('compassmot.reason.notStopped')
  }

  /**
   * Stops following it.
   *
   * @param phase what it came to
   */
  private end(phase: 'idle' | 'done'): void {
    if (this.run !== null) {
      clearTimeout(this.run.timer)
      this.run.conn.off(this.run.listener)
      this.run.unhook()
      this.run = null
      this.set({ phase })
    }
  }
}
