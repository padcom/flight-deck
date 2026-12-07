// A CAN bus for other programs of this computer's (Mission Planner's passthrough): they speak SLCAN over TCP, as to an adapter.
import type { ByteStream } from '@flight-deck/mavlink'
import type { Frame } from './dronecan'
import { SlcanReader, slcanLine } from './slcan'
import { chunksOf } from './tap'

/** The port where they find it. */
export const SHARE_PORT = 5500

/** The bus, shared. */
export class CanShare {
  /**
   * It begins.
   *
   * @param server what they connect to
   * @param send sends a frame on the bus
   */
  constructor(private readonly server: ByteStream, private readonly send: (frame: Frame) => void) {
    void this.listen()
  }

  /**
   * Tells the programs what is said on the bus.
   *
   * @param frame a frame
   */
  async hear(frame: Frame): Promise<void> {
    await this.say(slcanLine(frame))
  }

  /** Ends it. */
  close(): void {
    this.server.close()
  }

  /**
   * Says something to the programs.
   *
   * @param text what
   */
  private async say(text: string): Promise<void> {
    await Promise.allSettled([this.server.write(new TextEncoder().encode(text))])
  }

  /** Sends what the programs say, until it is closed. Each line is answered, as an adapter does. */
  private async listen(): Promise<void> {
    const reader = new SlcanReader()

    try {
      for await (const bytes of chunksOf(this.server)) {
        reader.push(bytes).forEach(frame => this.send(frame))
        await this.say(bytes.filter(byte => byte === 13).reduce(text => `${text}\r`, ''))
      }
    } catch {
      // It was closed.
    }
  }
}
