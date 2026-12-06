// A TCP connection as a byte stream (Pikoc's `std/net` `TcpStream`): SITL's TCP ports, a MAVLink router, a serial
// bridge.
import { type Socket, connect as netConnect } from 'node:net'
import { type ByteStream, Channel } from '@flight-deck/mavlink'

/**
 * A TCP connection to `port` on `hostname` (Pikoc's `connect`).
 *
 * @param port the port
 * @param hostname the address
 * @returns the connected socket
 */
export function connect(port: number, hostname = '127.0.0.1'): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = netConnect(port, hostname)
    socket.once('error', reject)
    socket.once('connect', () => {
      socket.off('error', reject)
      resolve(socket)
    })
  })
}

/** A TCP connection as a `ByteStream`, for protocol code that takes any byte stream. */
export class TcpStream implements ByteStream {
  private readonly inbox = new Channel<Uint8Array>()
  private error: Error | null = null

  /**
   * A stream over a connected socket.
   *
   * @param conn the connection (see `connect`, or a server's connection)
   */
  constructor(readonly conn: Socket) {
    conn.on('data', (data: Buffer) => {
      this.inbox.send(new Uint8Array(data))
    })
    conn.on('end', () => this.inbox.close())
    conn.on('close', () => this.inbox.close())
    conn.on('error', error => {
      this.error = error
      this.inbox.close()
    })
  }

  /**
   * The next bytes. Throws what the connection failed with, once what came before is read.
   *
   * @returns the bytes, or null once the connection has ended
   */
  async read(): Promise<Uint8Array | null> {
    const chunk = await this.inbox.receive()
    if (chunk === null && this.error !== null) {
      throw this.error
    }

    return chunk
  }

  /**
   * Writes all of `bytes`.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.conn.write(bytes, error => (error ? reject(error) : resolve()))
    })
  }

  /** Closes the connection once what was written is sent; reads end at once. */
  close(): void {
    this.inbox.close()
    this.conn.destroySoon()
  }
}
