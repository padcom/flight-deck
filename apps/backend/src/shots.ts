// The pictures the vehicle has taken, as it says of each (CAMERA_FEEDBACK).
import type { Shot } from '@flight-deck/contract'
import { CameraFeedback, type Received } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { Tap } from './tap'

/** How often they are looked at (ms), and how many are kept. */
const [TELL_MS, MOST] = [1000, 5000]

/** The pictures. */
export class Shots {
  private readonly shots = new Map<string, Shot>()
  private readonly tap: Tap
  private changed = false

  /**
   * The pictures.
   *
   * @param link the link
   * @param tell hears of them
   */
  constructor(link: Pick<VehicleLink, 'connection'>, private readonly tell: (shots: Shot[]) => void) {
    this.tap = new Tap(link, r => this.hear(r))
    setInterval(() => this.round(), TELL_MS).unref()
  }

  /** Tells them when there are others than before. */
  round(): void {
    if (this.tap.follow() && this.tap.conn !== null) {
      this.changed = this.shots.size > 0
      this.shots.clear()
    }
    if (this.changed) {
      this.changed = false
      this.tell([...this.shots.values()].slice(-MOST))
    }
  }

  /**
   * Notes one.
   *
   * @param r a message
   */
  private hear(r: Received): void {
    const m = r.message
    if (m instanceof CameraFeedback && m.lat !== 0) {
      this.changed = true
      this.shots.set(`${r.packet.header.sysid}.${m.camIdx}.${m.timeUsec}.${m.imgIdx}`, {
        index: m.imgIdx, lat: m.lat / 1e7, lon: m.lng / 1e7, alt: m.altRel, roll: m.roll, pitch: m.pitch, yaw: m.yaw,
      })
    }
  }
}
