// How much of what a vehicle sends arrives: its packets are numbered (0 to 255, over and over), so a gap says how many were lost.

/** How many packets a figure is of. */
const PACKETS = 50

/** The quality of a link. */
export class LinkQuality {
  /** The last number. */
  private last: number | null = null
  /** The packets that came, and those that were sent, since the last figure. */
  private came = 0
  private sent = 0

  /**
   * Takes a packet's number.
   *
   * @param seq the number
   * @returns the packets that came, in percent, once there are enough to say; else null
   */
  add(seq: number): number | null {
    this.sent += this.last === null ? 1 : ((seq - this.last - 1 + 256) % 256) + 1
    this.came += 1
    this.last = seq

    if (this.sent < PACKETS) {
      return null
    }
    const quality = this.came / this.sent * 100
    this.came = 0
    this.sent = 0

    return quality
  }
}
