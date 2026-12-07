// Listens to the link, whichever connection it has.
import type { ByteStream, MavLinkConnection, MavLinkData, Received } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'

/**
 * What comes of a stream, until it ends.
 *
 * @param stream the stream
 * @yields {Uint8Array} the bytes as they come
 */
export async function* chunksOf(stream: ByteStream): AsyncGenerator<Uint8Array> {
  // eslint-disable-next-line no-await-in-loop -- one after the other
  for (let bytes = await stream.read(); bytes !== null; bytes = await stream.read()) {
    yield bytes
  }
}

/** One that listens to the link. */
export class Tap {
  private off: (() => void) | null = null
  /** The connection it listens to, or null. */
  conn: MavLinkConnection | null = null

  /**
   * A tap.
   *
   * @param link the link
   * @param hear hears the messages
   * @param hearSent hears what is sent on it
   */
  constructor(
    private readonly link: Pick<VehicleLink, 'connection'>,
    private readonly hear: (r: Received) => void,
    private readonly hearSent?: (message: MavLinkData, bytes: number) => void,
  ) {}

  /**
   * Listens to the connection the link has now.
   *
   * @returns whether it is another than before
   */
  follow(): boolean {
    const conn = this.link.connection()?.conn ?? null
    const other = conn !== this.conn
    if (other) {
      this.stop()
      this.start(conn)
    }

    return other
  }

  /** Listens no more. */
  stop(): void {
    this.off?.()
    this.off = null
    this.conn = null
  }

  /**
   * Listens to a connection.
   *
   * @param conn the connection, or null
   */
  private start(conn: MavLinkConnection | null): void {
    this.conn = conn

    if (conn !== null) {
      const id = conn.on(this.hear)
      const offSent = this.hearSent === undefined ? undefined : conn.onSent(this.hearSent)
      this.off = () => {
        conn.off(id)
        offSent?.()
      }
    }
  }
}
