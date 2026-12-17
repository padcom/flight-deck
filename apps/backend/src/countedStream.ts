// A link's stream, counted, and silent while nothing is to be sent.
import type { ByteStream } from '@flight-deck/mavlink'

/** The stream. */
export class CountedStream implements ByteStream {
  /** The bytes that came. */
  came = 0
  /** The bytes that were sent. */
  sent = 0
  /** What is shown the bytes that come, if anything is. */
  tap: ((bytes: Uint8Array) => void) | null = null

  /**
   * A stream over another.
   *
   * @param stream the other
   * @param silent whether nothing is sent
   */
  constructor(private readonly stream: ByteStream, private readonly silent: () => boolean) {}

  /**
   * The next bytes.
   *
   * @returns the bytes, or null once it has ended
   */
  async read(): Promise<Uint8Array | null> {
    const bytes = await this.stream.read()
    if (bytes !== null) {
      this.took(bytes)
    }

    return bytes
  }

  /**
   * Counts bytes that came, and shows them to the tap.
   *
   * @param bytes the bytes
   */
  private took(bytes: Uint8Array): void {
    this.came += bytes.length
    this.tap?.(bytes)
  }

  /**
   * Sends bytes, unless nothing is to be sent.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    if (!this.silent()) {
      await this.stream.write(bytes)
      this.sent += bytes.length
    }
  }

  /** Ends it. */
  close(): void {
    this.stream.close()
  }
}
