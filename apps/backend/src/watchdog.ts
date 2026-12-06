// Whether the vehicle is still heard: its heartbeat comes once a second, so none for `lostAfterMs` means the link is lost
// (a radio out of range, a cable pulled from a port that doesn't say so), and the next one means it is back. As Mission
// Planner: a lost link is not dropped, it comes back by itself.
import { Heartbeat, type MavLinkConnection, type Received } from '@flight-deck/mavlink'

/** What the watchdog tells. */
export interface WatchdogListener {
  /** No heartbeat for a while. */
  lost(): void
  /** A heartbeat again, after `lost`. */
  back(): void
}

/** How the watchdog works. */
export interface WatchdogOptions {
  /** How long without a heartbeat means lost (ms). */
  lostAfterMs: number
  /** How often to look (ms). */
  everyMs: number
  /** The clock (ms). */
  clock: () => number
}

/** Watches one vehicle's heartbeats on a connection. */
export class HeartbeatWatchdog {
  private last: number
  private isLost = false
  private readonly listener: number
  private readonly timer: ReturnType<typeof setInterval>

  /**
   * Starts watching.
   *
   * @param conn the connection
   * @param system the vehicle's system id
   * @param tell who hears
   * @param options how it works
   */
  constructor(
    private readonly conn: MavLinkConnection,
    private readonly system: number,
    private readonly tell: WatchdogListener,
    private readonly options: WatchdogOptions,
  ) {
    this.last = options.clock()
    this.listener = conn.on(r => this.heard(r))
    this.timer = setInterval(() => this.look(), options.everyMs)
  }

  /**
   * Whether the link is lost now.
   *
   * @returns true when it is
   */
  lost(): boolean {
    return this.isLost
  }

  /** Stops watching. */
  stop(): void {
    clearInterval(this.timer)
    this.conn.off(this.listener)
  }

  /**
   * Takes note of the vehicle's heartbeat.
   *
   * @param r a message
   */
  private heard(r: Received): void {
    if (r.message instanceof Heartbeat && r.packet.header.sysid === this.system) {
      this.last = this.options.clock()
      this.settle(false)
    }
  }

  /** Looks whether the last heartbeat is too old. */
  private look(): void {
    this.settle(this.options.clock() - this.last >= this.options.lostAfterMs)
  }

  /**
   * Says so when the link became lost, or came back.
   *
   * @param lost whether it is lost now
   */
  private settle(lost: boolean): void {
    if (lost !== this.isLost) {
      this.isLost = lost

      if (lost) {
        this.tell.lost()
      } else {
        this.tell.back()
      }
    }
  }
}
