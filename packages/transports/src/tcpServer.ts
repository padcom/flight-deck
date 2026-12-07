// A TCP server as a byte stream: what is written goes to everyone connected (none: nowhere), and what they send is read as it
// comes. For other ground stations, which connect to this one.
import { type Server, type Socket, createServer } from 'node:net'
import { type ByteStream, Channel } from '@flight-deck/mavlink'

/** The most that may wait for one who takes nothing (bytes): then they are let go. */
const MOST_WAITING = 1_000_000

/** The server as a `ByteStream`. */
export class TcpServerStream implements ByteStream {
  private readonly inbox = new Channel<Uint8Array>()
  private readonly sockets = new Set<Socket>()

  /**
   * A stream over a server that listens.
   *
   * @param server the server
   */
  constructor(private readonly server: Server) {
    server.on('connection', socket => this.join(socket))
    server.on('error', () => this.close())
  }

  /**
   * The port it listens on.
   *
   * @returns the port
   */
  get port(): number {
    const address = this.server.address()

    return typeof address === 'object' && address !== null ? address.port : 0
  }

  /**
   * The next bytes from anyone.
   *
   * @returns the bytes, or null once it is closed
   */
  read(): Promise<Uint8Array | null> {
    return this.inbox.receive()
  }

  /**
   * Writes to everyone connected, and waits for none of them.
   *
   * @param bytes the bytes
   * @returns done
   */
  write(bytes: Uint8Array): Promise<void> {
    this.sockets.forEach(socket => {
      if (socket.writableLength > MOST_WAITING) {
        socket.destroy()
      } else {
        socket.write(bytes)
      }
    })

    return Promise.resolve()
  }

  /** Lets everyone go, and listens no more. */
  close(): void {
    this.inbox.close()
    this.sockets.forEach(socket => socket.destroy())
    this.server.close()
  }

  /**
   * Takes one who connects.
   *
   * @param socket the connection
   */
  private join(socket: Socket): void {
    this.sockets.add(socket)
    socket.on('data', (data: Buffer) => this.inbox.send(new Uint8Array(data)))
    socket.on('error', () => socket.destroy())
    socket.on('close', () => this.sockets.delete(socket))
  }
}

/**
 * Listens for TCP connections.
 *
 * @param port the port (0: any free one)
 * @param hostname the address of this computer's
 * @returns the stream, once it listens
 */
export function listenTcp(port: number, hostname: string): Promise<TcpServerStream> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(port, hostname, () => {
      server.off('error', reject)
      resolve(new TcpServerStream(server))
    })
  })
}
