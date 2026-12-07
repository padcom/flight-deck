// A WebSocket as a byte stream: a telemetry bridge that speaks to browsers.
import { type ByteStream, Channel } from '@flight-deck/mavlink'

/** A WebSocket as a `ByteStream`. */
export class WsStream implements ByteStream {
  private readonly inbox = new Channel<Uint8Array>()

  /**
   * A stream over a WebSocket that is open.
   *
   * @param socket the WebSocket
   */
  constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', ({ data }: { data: unknown }) => {
      this.inbox.send(data instanceof ArrayBuffer ? new Uint8Array(data) : new TextEncoder().encode(String(data)))
    })
    socket.addEventListener('close', () => this.inbox.close())
    socket.addEventListener('error', () => this.inbox.close())
  }

  /**
   * The next bytes.
   *
   * @returns the bytes, or null once the connection has ended
   */
  read(): Promise<Uint8Array | null> {
    return this.inbox.receive()
  }

  /**
   * Sends bytes.
   *
   * @param bytes the bytes
   * @returns when they are on their way
   */
  write(bytes: Uint8Array): Promise<void> {
    if (this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('The connection closed'))
    }
    this.socket.send(Uint8Array.from(bytes))

    return Promise.resolve()
  }

  /** Closes the connection. */
  close(): void {
    this.inbox.close()
    this.socket.close()
  }
}

/**
 * Connects to a WebSocket.
 *
 * @param url its address (`ws://` or `wss://`)
 * @returns the stream
 */
export function connectWs(url: string): Promise<WsStream> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    socket.addEventListener('open', () => resolve(new WsStream(socket)), { once: true })
    socket.addEventListener('error', () => reject(new Error(`No connection to ${url}`)), { once: true })
  })
}
