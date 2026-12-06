// A UDP socket as a byte stream (Pikoc's `std/net` `UdpStream`): what MAVESP8266 and SITL's UDP ports expect, where the
// ground station learns its peer from the first datagram it receives.
import { type Socket, createSocket } from 'node:dgram'
import { type ByteStream, Channel } from '@flight-deck/mavlink'

/** A datagram received, with where it came from. */
interface Datagram {
  /** Its bytes. */
  data: Uint8Array
  /** The sender's port. */
  port: number
  /** The sender's address. */
  host: string
}

/**
 * A UDP socket bound to `port` (0: one the system picks) on `hostname` (Pikoc's `bind`).
 *
 * @param port the port
 * @param hostname the address
 * @returns the bound socket
 */
export function bind(port = 0, hostname = '127.0.0.1'): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createSocket(hostname.includes(':') ? 'udp6' : 'udp4')
    socket.once('error', reject)
    socket.bind(port, hostname, () => {
      socket.off('error', reject)
      resolve(socket)
    })
  })
}

/**
 * A UDP socket as a `ByteStream`: datagrams from anyone are read; writes go to `peerPort` and `peerHost`, or, until one
 * is given, to whoever sent the first datagram read (and are dropped while nobody has).
 */
export class UdpStream implements ByteStream {
  private readonly inbox = new Channel<Datagram>()
  private closed = false

  /**
   * A stream over a bound socket.
   *
   * @param socket the socket (see `bind`)
   * @param peerPort where writes go (null: learnt from the first datagram read)
   * @param peerHost the peer's address (default 127.0.0.1)
   */
  constructor(readonly socket: Socket, public peerPort: number | null = null, public peerHost: string | null = null) {
    socket.on('message', (data, from) => {
      this.inbox.send({ data: new Uint8Array(data), port: from.port, host: from.address })
    })
    socket.on('close', () => this.inbox.close())
    socket.on('error', () => this.inbox.close())
  }

  /**
   * The next datagram; the first one read makes its sender the peer, unless there is one.
   *
   * @returns its bytes, or null once the socket is closed
   */
  async read(): Promise<Uint8Array | null> {
    const d = await this.inbox.receive()
    if (d === null) {
      return null
    }
    if (this.peerPort === null) {
      this.peerPort = d.port
      this.peerHost = d.host
    }

    return d.data
  }

  /**
   * Sends `bytes` as one datagram to the peer (dropped while there is none).
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    const port = this.peerPort
    if (port === null) {
      return
    }
    await new Promise<void>((resolve, reject) => {
      this.socket.send(bytes, port, this.peerHost ?? '127.0.0.1', error => (error ? reject(error) : resolve()))
    })
  }

  /** Closes the socket: reads end. */
  close(): void {
    this.inbox.close()

    if (!this.closed) {
      this.closed = true
      this.socket.close()
    }
  }
}
