// The compass calibration of the simulated autopilot, as ArduPilot does it (see compasscal.ts in @flight-deck/vehicle
// for the protocol and where it is in the source):
//  - MAV_CMD_DO_START_MAG_CAL is refused (FAILED, "Disarm to allow compass calibration") while the vehicle is armed,
//    and when the compasses asked for are none it has; otherwise it is acked ACCEPTED at once and each compass asked
//    for runs: MAG_CAL_PROGRESS every `progressMs`, `stepPct` per time (step one up to half, step two after), with the
//    completion mask lit in proportion, then the report: SUCCESS (or the status `failWith` says) with fitness and
//    offsets, sent again every `progressMs` until the result is accepted or cancelled.
//  - MAV_CMD_DO_ACCEPT_MAG_CAL keeps the results of the compasses it names (0 is all), FAILED when none of them has a
//    successful one; the report says `autosaved` after it. MAV_CMD_DO_CANCEL_MAG_CAL stops those compasses and drops
//    what they had, ACCEPTED always.
//  - Nothing is kept unless it is accepted, or the start asked for autosave (and then at once, when a compass
//    succeeds): `saved` says which.
// Faults for tests: `refuse` (the start is answered FAILED), `failWith` (the status a compass ends in instead of
// SUCCESS, 0 for none), `silent` (the start is acked and nothing else is ever said), `swallowAcks` (that many commands
// are carried out and not acked).
import {
  ArdupilotmegaMavCmd as ApmCmd, CommandAck, CommandLong, MagCalProgress, MagCalReport, MavResult, MavSeverity,
  StatusText, type MavLinkConnection, type Received,
} from '@flight-deck/mavlink'
import { CompassStatus, wholeNumber } from '@flight-deck/vehicle'

/** The commands of the compass calibration. */
const COMMANDS: number[] = [ApmCmd.DO_START_MAG_CAL, ApmCmd.DO_ACCEPT_MAG_CAL, ApmCmd.DO_CANCEL_MAG_CAL]

/**
 * One byte of the 80 bits of the completion mask, of which the first `lit` are lit.
 *
 * @param b the byte (0 .. 9)
 * @param lit how many bits are lit
 * @returns the byte
 */
function completionByte(b: number, lit: number): number {
  const n = Math.min(Math.max(lit - b * 8, 0), 8)

  return (1 << n) - 1
}

/** One compass of the simulated vehicle. */
class SimCompassState {
  /** Its status (`CompassStatus`). */
  status = 0
  /** How far it is (%). */
  pct = 0
  /** Which attempt. */
  attempt = 1
  /** Whether its result is kept. */
  saved = false
  /** Whether the saved report has gone out once since it was accepted. */
  told = false
}

/** The compass calibration commands of the simulated autopilot. */
export class SimCompass {
  /** How many compasses the vehicle has. */
  compasses = 2
  /** How often the progress and the reports go out (ms). */
  progressMs = 100
  /** How much a compass advances each time (%). */
  stepPct = 10
  /** The start is answered FAILED. */
  refuse = false
  /** The status a compass ends in instead of SUCCESS (0: none). */
  failWith = 0
  /** The start is acked and nothing else is ever said. */
  silent = false
  /** The vehicle says nothing more (a link that is gone): progress and reports stop where they are. */
  mute = false
  /** How many of the next commands are carried out and not acked (an ack lost on the link). */
  swallowAcks = 0
  /** How many starts came. */
  starts = 0
  /** How many accepts kept something. */
  accepts = 0
  /** How many cancels came. */
  cancels = 0
  /** The last start's compasses (0: all). */
  lastMask = 0
  /** The last start's retry. */
  lastRetry = false
  /** The last start's autosave. */
  lastAutosave = false
  /** The last start's delay. */
  lastDelay = 0
  /** The last start's autoreboot. */
  lastAutoreboot = false
  /** The compasses. */
  readonly states: SimCompassState[] = []
  private timer: ReturnType<typeof setInterval> | undefined = undefined
  private readonly handlers = new Map<number, (m: CommandLong, mask: number) => void>([
    [ApmCmd.DO_START_MAG_CAL, (m, mask) => this.begin(m, mask)],
    [ApmCmd.DO_ACCEPT_MAG_CAL, (m, mask) => this.accept(mask)],
    [ApmCmd.DO_CANCEL_MAG_CAL, (m, mask) => this.cancel(mask)],
  ])

  /**
   * The compass calibration of a simulated vehicle.
   *
   * @param conn the vehicle's connection
   * @param armed whether the vehicle is armed
   * @param forMe whether a message to a system and component is for this vehicle
   */
  constructor(
    readonly conn: MavLinkConnection,
    readonly armed: () => boolean,
    readonly forMe: (system: number, component: number) => boolean,
  ) {}

  /** Stops the progress and the reports (the simulator stops). */
  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  /**
   * Whether the compass `id` has its result kept (accepted, or saved by itself).
   *
   * @param id the compass
   * @returns true when kept
   */
  saved(id: number): boolean {
    return this.states[id]?.saved ?? false
  }

  /**
   * The status of compass `id`.
   *
   * @param id the compass
   * @returns its `CompassStatus` (0 for a compass that never ran)
   */
  statusOf(id: number): number {
    return this.states[id]?.status ?? 0
  }

  /**
   * The offsets the report of compass `id` gives (they are the same every time).
   *
   * @param id the compass
   * @returns x, y and z
   */
  offsetsOf(id: number): [number, number, number] {
    return [(id + 1) * 10, -5, 2.5]
  }

  /**
   * Handles one message.
   *
   * @param r the message
   * @returns whether it was one of the compass calibration's
   */
  handle(r: Received): boolean {
    const m = r.message
    if (!(m instanceof CommandLong) || !COMMANDS.includes(m.command)) {
      return false
    }
    if (this.forMe(m.targetSystem, m.targetComponent)) {
      this.command(m)
    }

    return true
  }

  /**
   * Whether the vehicle is armed.
   *
   * @returns true when armed
   */
  private isArmed(): boolean {
    return this.armed()
  }

  /**
   * A command of the compass calibration for this vehicle: FAILED for a mask that is not one.
   *
   * @param m the command
   */
  private command(m: CommandLong): void {
    const mask = wholeNumber(m.param1)
    if (mask < 0 || mask > 255) {
      this.ack(m.command, MavResult.FAILED)

      return
    }
    this.handlers.get(m.command)?.(m, mask)
  }

  /**
   * Sends a COMMAND_ACK (unless it is to be swallowed).
   *
   * @param command the MAV_CMD
   * @param result the MAV_RESULT
   */
  private ack(command: number, result: number): void {
    if (this.swallowAcks > 0) {
      this.swallowAcks -= 1

      return
    }
    const a = new CommandAck()
    a.command = command
    a.result = result
    void this.conn.send(a)
  }

  /**
   * Says something in STATUSTEXT (NOTICE).
   *
   * @param text what
   */
  private say(text: string): void {
    const s = new StatusText()
    s.severity = MavSeverity.NOTICE
    s.text = text
    void this.conn.send(s)
  }

  /**
   * Whether a mask names a compass: 0 is all.
   *
   * @param mask the mask
   * @param id the compass
   * @returns true when named
   */
  private names(mask: number, id: number): boolean {
    return id < this.compasses && (mask === 0 || ((mask >> id) & 1) !== 0)
  }

  /**
   * Whether a mask names any compass the vehicle has.
   *
   * @param mask the mask
   * @returns true when it does
   */
  private namesAny(mask: number): boolean {
    for (let id = 0; id < this.compasses; id++) {
      if (this.names(mask, id)) {
        return true
      }
    }

    return false
  }

  /**
   * Why a start is refused, or "" when it is not.
   *
   * @param mask the compasses asked for
   * @returns the text, or ""
   */
  private startRefusal(mask: number): string {
    if (this.isArmed()) {
      return 'Disarm to allow compass calibration'
    }

    return this.refuse || !this.namesAny(mask) ? 'Compass calibration failed to start' : ''
  }

  /**
   * MAV_CMD_DO_START_MAG_CAL.
   *
   * @param m the command
   * @param mask the compasses asked for
   */
  private begin(m: CommandLong, mask: number): void {
    const why = this.startRefusal(mask)
    if (why !== '') {
      this.say(why)
      this.ack(m.command, MavResult.FAILED)

      return
    }
    this.record(m, mask)
    this.ack(m.command, MavResult.ACCEPTED)
    this.restart(mask)
  }

  /**
   * Notes what a start asked for.
   *
   * @param m the command
   * @param mask the compasses asked for
   */
  private record(m: CommandLong, mask: number): void {
    this.starts += 1
    this.lastMask = mask
    this.lastRetry = m.param2 !== 0
    this.lastAutosave = m.param3 !== 0
    this.lastDelay = wholeNumber(m.param4)
    this.lastAutoreboot = m.param5 !== 0
  }

  /**
   * The compasses asked for start again, and the progress goes out every `progressMs` (unless `silent`).
   *
   * @param mask the compasses asked for
   */
  private restart(mask: number): void {
    clearInterval(this.timer)
    this.timer = undefined

    while (this.states.length < this.compasses) {
      this.states.push(new SimCompassState())
    }
    this.resetNamed(mask)

    if (!this.silent) {
      this.timer = setInterval(() => this.tick(), this.progressMs)
    }
  }

  /**
   * The compasses a mask names wait to start, with nothing kept.
   *
   * @param mask the mask
   */
  private resetNamed(mask: number): void {
    this.states.forEach((s, id) => {
      if (this.names(mask, id)) {
        s.status = CompassStatus.WAITING_TO_START
        s.pct = 0
        s.saved = false
        s.told = false
      }
    })
  }

  /**
   * The mask of the compasses that are not NOT_STARTED.
   *
   * @returns the mask
   */
  private calMask(): number {
    let mask = 0
    this.states.forEach((s, id) => {
      if (s.status !== CompassStatus.NOT_STARTED) {
        mask |= 1 << id
      }
    })

    return mask
  }

  /** One step: each running compass reports its progress and moves on, each finished one is reported (until it is accepted). */
  private tick(): void {
    if (this.mute) {
      return
    }
    this.states.forEach((s, id) => this.tickOne(id, s))
  }

  /**
   * One step of one compass.
   *
   * @param id the compass
   * @param s its state
   */
  private tickOne(id: number, s: SimCompassState): void {
    if (CompassStatus.isRunning(s.status)) {
      this.advance(id, s)
    } else if (this.reportDue(s)) {
      this.sendReport(id, s)
      s.told = s.saved
    }
  }

  /**
   * Whether a compass's report goes out: it is done, and not saved and told already.
   *
   * @param s the compass
   * @returns true when it goes out
   */
  private reportDue(s: SimCompassState): boolean {
    return CompassStatus.isDone(s.status) && !(s.saved && s.told)
  }

  /**
   * A running compass reports its progress and moves on.
   *
   * @param id the compass
   * @param s its state
   */
  private advance(id: number, s: SimCompassState): void {
    this.sendProgress(id, s)
    s.pct = Math.min(s.pct + this.stepPct, 100)
    s.status = s.pct >= 50 ? CompassStatus.RUNNING_STEP_TWO : CompassStatus.RUNNING_STEP_ONE

    if (s.pct >= 100) {
      this.finish(s)
    }
  }

  /**
   * A compass ends: SUCCESS (saved at once when the start asked for autosave), or `failWith`.
   *
   * @param s the compass
   */
  private finish(s: SimCompassState): void {
    s.status = this.failWith !== 0 ? this.failWith : CompassStatus.SUCCESS

    if (s.status === CompassStatus.SUCCESS && this.lastAutosave) {
      s.saved = true
    }
  }

  /**
   * Sends MAG_CAL_PROGRESS.
   *
   * @param id the compass
   * @param s its state
   */
  private sendProgress(id: number, s: SimCompassState): void {
    const p = new MagCalProgress()
    p.compassId = id
    p.calMask = this.calMask()
    p.calStatus = s.status
    p.attempt = s.attempt
    p.completionPct = s.pct
    p.completionMask = this.completion(s.pct)
    p.directionX = 1
    void this.conn.send(p)
  }

  /**
   * The 80 bits of the completion mask: the first `pct * 80 / 100` are lit.
   *
   * @param pct how far the compass is
   * @returns the 10 bytes
   */
  private completion(pct: number): number[] {
    const lit = Math.trunc(pct * 80 / 100)

    return Array.from({ length: 10 }, (_, b) => completionByte(b, lit))
  }

  /**
   * Sends MAG_CAL_REPORT.
   *
   * @param id the compass
   * @param s its state
   */
  private sendReport(id: number, s: SimCompassState): void {
    const [ofsX, ofsY, ofsZ] = this.offsetsOf(id)
    const r = new MagCalReport()
    r.compassId = id
    r.calMask = this.calMask()
    r.calStatus = s.status
    r.autosaved = s.saved ? 1 : 0
    r.fitness = s.status === CompassStatus.SUCCESS ? 12.5 : 0
    r.ofsX = ofsX
    r.ofsY = ofsY
    r.ofsZ = ofsZ
    r.diagX = 1
    r.diagY = 1
    r.diagZ = 1
    r.scaleFactor = 1
    void this.conn.send(r)
  }

  /**
   * Keeps the successful results of the compasses a mask names.
   *
   * @param mask the mask (0: all)
   * @returns whether any was kept
   */
  private keep(mask: number): boolean {
    let any = false
    this.states.forEach((s, id) => {
      if (this.names(mask, id) && s.status === CompassStatus.SUCCESS) {
        s.saved = true
        any = true
      }
    })

    return any
  }

  /**
   * MAV_CMD_DO_ACCEPT_MAG_CAL: FAILED when none of the compasses named has a successful result.
   *
   * @param mask the compasses (0: all)
   */
  private accept(mask: number): void {
    const any = this.keep(mask)
    if (any) {
      this.accepts += 1
    }
    this.ack(ApmCmd.DO_ACCEPT_MAG_CAL, any ? MavResult.ACCEPTED : MavResult.FAILED)
  }

  /**
   * MAV_CMD_DO_CANCEL_MAG_CAL: the compasses named stop and drop what they had.
   *
   * @param mask the compasses (0: all)
   */
  private cancel(mask: number): void {
    this.cancels += 1
    this.states.forEach((s, id) => {
      if (this.names(mask, id)) {
        s.status = CompassStatus.NOT_STARTED
        s.pct = 0
      }
    })
    this.ack(ApmCmd.DO_CANCEL_MAG_CAL, MavResult.ACCEPTED)
  }
}
