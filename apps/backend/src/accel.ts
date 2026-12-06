// The full accelerometer calibration as the UI runs it (packages/vehicle accelcal.ts has the protocol): the vehicle is asked
// to start (it calibrates its gyroscopes first and acks after that), then asks for each of the six positions, again every
// second until it is answered; the UI shows the position asked for and says when the vehicle is there (`next`), which is
// answered to the vehicle once; the vehicle samples and asks for the next, and ends with success or failure. Every change is
// told to the listener. A request for a new position (or the end) while an answer is awaited means that answer was taken:
// the vehicle asks for the next one before its ack is read. Nothing in the protocol cancels a calibration: `cancel` stops
// following it, and the vehicle gives up by itself.
import type { AccelCalState, ControlOutcome } from '@flight-deck/contract'
import { MavResult, type MavLinkConnection } from '@flight-deck/mavlink'
import { AccelCalKind, AccelPosition, Calibration, type Target } from '@flight-deck/vehicle'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

/** No accelerometer calibration. */
export const ACCEL_IDLE: AccelCalState = { phase: 'idle', position: null, done: [] }

/** How long the vehicle may ask for nothing before the calibration is taken for lost (ms; it asks every second). */
export const ACCEL_SILENCE_MS = 30_000

/** The phases of a calibration that runs. */
const RUNNING = new Set<AccelCalState['phase']>(['starting', 'place', 'confirming', 'sampling'])

/**
 * Whether a calibration runs in a state.
 *
 * @param state the state
 * @returns true while it runs
 */
export function accelRunning(state: AccelCalState): boolean {
  return RUNNING.has(state.phase)
}

/** A full calibration that runs. */
export class AccelRun {
  private current: AccelCalState = { phase: 'starting', position: null, done: [] }
  private readonly abort = new AbortController()
  /** For the commands (not stopped by `cancel`). */
  private readonly commands: Calibration
  /** For the vehicle's requests (stopped by `cancel`). */
  private readonly watch: Calibration
  /** The position answered last (0: none). */
  private answered = 0
  /** Whether it is over (ended, failed or cancelled). */
  private over = false
  /** Whether it was cancelled: nothing more is told. */
  private cancelled = false

  /**
   * A calibration of the vehicle, not started.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param tell told of each change
   * @param silenceMs how long the vehicle may ask for nothing
   */
  constructor(
    conn: MavLinkConnection,
    target: Target,
    private readonly tell: (s: AccelCalState) => void,
    readonly silenceMs = ACCEL_SILENCE_MS,
  ) {
    this.commands = new Calibration(conn, target)
    this.watch = new Calibration(conn, target, { signal: this.abort.signal })
  }

  /**
   * Where it is.
   *
   * @returns the state
   */
  state(): AccelCalState {
    return this.current
  }

  /**
   * Asks the vehicle to start, and follows its requests once it took the start.
   *
   * @returns how the start went
   */
  async start(): Promise<ControlOutcome> {
    this.set(this.current)
    const result = await answerOf(() => this.commands.startAccel(AccelCalKind.FULL))
    if (this.over) {
      return refusal('cal.reason.cancelled')
    }
    if (result !== MavResult.ACCEPTED) {
      const outcome = outcomeOfResult(result)
      this.fail('cal.reason.notStarted')

      return outcome
    }
    void this.follow()

    return DONE
  }

  /**
   * Tells the vehicle it is in the position it asked for.
   *
   * @returns how the vehicle took it
   */
  async next(): Promise<ControlOutcome> {
    const asked = this.current
    if (asked.phase !== 'place' || asked.position === null) {
      return refusal('cal.reason.notAsked')
    }
    const { position } = asked
    this.set({ ...asked, phase: 'confirming' })
    const result = await answerOf(() => this.commands.confirm(position))

    return this.overtaken() ? this.afterward() : this.confirmed(asked, result)
  }

  /**
   * Whether something came before the answer to a confirmation: the vehicle asked for the next position or ended, or the
   * calibration failed or was cancelled.
   *
   * @returns true when it did
   */
  private overtaken(): boolean {
    return this.over || this.current.phase !== 'confirming'
  }

  /**
   * Takes the vehicle's answer to a confirmation in.
   *
   * @param asked the state it was asked in
   * @param result the answer, null for none
   * @returns the outcome
   */
  private confirmed(asked: AccelCalState, result: number | null): ControlOutcome {
    if (result !== MavResult.ACCEPTED) {
      this.set(asked)

      return outcomeOfResult(result)
    }
    this.took(asked.position!)

    return DONE
  }

  /**
   * How a confirmation ended that something overtook: the vehicle asked for the next position or ended (the answer was taken),
   * or the calibration failed or was cancelled.
   *
   * @returns the outcome
   */
  private afterward(): ControlOutcome {
    return !this.over || this.current.phase === 'success' ? DONE : refusal(this.failure())
  }

  /**
   * Why it is over, when it is not a success.
   *
   * @returns a message key of the UI
   */
  private failure(): string {
    return (this.cancelled ? undefined : this.current.reasonKey) ?? 'cal.reason.cancelled'
  }

  /** Stops following it: the vehicle is not told (nothing in the protocol says it), and gives up by itself. */
  cancel(): void {
    this.cancelled = true
    this.over = true
    this.abort.abort()
  }

  /** Reads the vehicle's requests until the end. */
  private async follow(): Promise<void> {
    try {
      while (!this.over) {
        // eslint-disable-next-line no-await-in-loop -- one request after the other
        this.heard(await this.watch.prompt(this.silenceMs))
      }
    } catch {
      // Aborted: cancelled, nothing more to say.
    }
  }

  /**
   * Takes a request of the vehicle in.
   *
   * @param position what it asked for, null for nothing in time
   */
  private heard(position: number | null): void {
    if (this.over) {
      // Cancelled while it waited.
    } else if (position === null) {
      this.fail('cal.reason.silent')
    } else {
      this.asked(position)
    }
  }

  /**
   * Takes a request for a position, or the end, in.
   *
   * @param position the position, or the end
   */
  private asked(position: number): void {
    if (AccelPosition.isEnd(position)) {
      this.end(position)
    } else if (this.isNew(position)) {
      this.ask(position)
    }
  }

  /**
   * Whether a request is for a position not answered nor asked already (the vehicle asks again every second).
   *
   * @param position the position
   * @returns true for a new one
   */
  private isNew(position: number): boolean {
    return AccelPosition.isPlacement(position) && position !== this.answered && position !== this.current.position
  }

  /**
   * The vehicle asks for a new position.
   *
   * @param position the position
   */
  private ask(position: number): void {
    if (this.current.phase === 'confirming') {
      this.took(this.current.position!)
    }
    this.set({ phase: 'place', position, done: this.current.done })
  }

  /**
   * The vehicle took a position.
   *
   * @param position the position
   */
  private took(position: number): void {
    this.answered = position
    const done = this.current.done.includes(position) ? this.current.done : [...this.current.done, position]
    this.set({ phase: 'sampling', position: null, done })
  }

  /**
   * The vehicle says how it ended.
   *
   * @param end success or failed
   */
  private end(end: number): void {
    if (this.current.phase === 'confirming') {
      this.took(this.current.position!)
    }
    if (end === AccelPosition.SUCCESS) {
      this.over = true
      this.set({ phase: 'success', position: null, done: this.current.done })
    } else {
      this.fail('cal.reason.accelFailed')
    }
  }

  /**
   * It failed.
   *
   * @param reasonKey why, a message key of the UI
   */
  private fail(reasonKey: string): void {
    this.over = true
    this.abort.abort()
    this.set({ phase: 'failed', position: null, done: this.current.done, reasonKey })
  }

  /**
   * Changes the state and says so.
   *
   * @param state the state
   */
  private set(state: AccelCalState): void {
    this.current = state

    if (!this.cancelled) {
      this.tell(state)
    }
  }
}
