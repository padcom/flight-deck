// A link's stream, counted, and silent while nothing is to be sent.
import type { ByteStream } from '@flight-deck/mavlink'

/** The stream. */
export class CountedStream implements ByteStream {
  /** The bytes that came. */
  came = 0
  /** The bytes that were sent. */
  sent = 0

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
    this.came += bytes?.length ?? 0

    return bytes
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
