// Byte streams: what MAVLink travels over. A serial port, a TCP connection, a UDP peer, a file or a test double: the
// library sees only `ByteStream`. The adapters to real ports live in packages/transports (node).

/** Bytes in and out. */
export interface ByteStream {
  /** The next bytes, as soon as some are there; null once the stream has ended. */
  read(): Promise<Uint8Array | null>
  /** Writes all of `bytes`, in order with earlier writes. */
  write(bytes: Uint8Array): Promise<void>
  /** Ends the stream: a `read()` still waiting, and later ones, give null. */
  close(): void
}

/**
 * The chunks a stream gives, until it ends.
 *
 * @param stream the stream
 * @yields {Uint8Array} each chunk
 */
export async function* chunks(stream: ByteStream): AsyncGenerator<Uint8Array> {
  // eslint-disable-next-line no-await-in-loop -- one read after the other
  for (let chunk = await stream.read(); chunk !== null; chunk = await stream.read()) {
    yield chunk
  }
}

/** A queue of values with waiting readers; once closed, reads give what's left, then null. */
export class Channel<T> implements AsyncIterable<T> {
  private items: T[] = []
  private waiters: ((value: T | null) => void)[] = []
  private closed = false

  /**
   * The values waiting to be received.
   *
   * @returns the values waiting to be received
   */
  get size(): number {
    return this.items.length
  }

  /**
   * Whether `close` was called.
   *
   * @returns whether `close` was called
   */
  get isClosed(): boolean {
    return this.closed
  }

  /**
   * Hands `value` to a waiting reader, or queues it.
   *
   * @param value the value
   * @returns false once the channel is closed (the value is dropped)
   */
  send(value: T): boolean {
    if (this.closed) {
      return false
    }
    const waiter = this.waiters.shift()
    if (waiter) {
      waiter(value)
    } else {
      this.items.push(value)
    }

    return true
  }

  /**
   * The next value, or null once the channel is closed and empty.
   *
   * @returns the value
   */
  receive(): Promise<T | null> {
    if (this.items.length > 0) {
      return Promise.resolve(this.items.shift() as T)
    }
    if (this.closed) {
      return Promise.resolve(null)
    }

    return new Promise(resolve => {
      this.waiters.push(resolve)
    })
  }

  /** Ends the channel: waiting readers get null. */
  close(): void {
    this.closed = true

    for (const waiter of this.waiters.splice(0)) {
      waiter(null)
    }
  }

  /**
   * The values until the channel is closed and empty.
   *
   * @yields {T} each value
   */
  async* [Symbol.asyncIterator](): AsyncGenerator<T> {
    // eslint-disable-next-line no-await-in-loop -- one value after the other
    for (let v = await this.receive(); v !== null; v = await this.receive()) {
      yield v
    }
  }
}

/** One end of an in-memory pipe: what one end writes, the other reads. */
export class MemoryStream implements ByteStream {
  /** What the other end wrote. */
  readonly inbox = new Channel<Uint8Array>()
  /** The other end. */
  peer: MemoryStream | null = null

  /**
   * Two connected ends.
   *
   * @returns the ends
   */
  static pair(): [MemoryStream, MemoryStream] {
    const a = new MemoryStream()
    const b = new MemoryStream()
    a.peer = b
    b.peer = a

    return [a, b]
  }

  /**
   * The next bytes the peer wrote.
   *
   * @returns the bytes, or null once closed
   */
  read(): Promise<Uint8Array | null> {
    return this.inbox.receive()
  }

  /**
   * Delivers a copy of `bytes` to the peer (dropped once the pipe is closed).
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    await Promise.resolve(this.peer?.inbox.send(bytes.slice()))
  }

  /** Ends both directions: reads on either end give null once what was sent is read. */
  close(): void {
    this.inbox.close()
    this.peer?.inbox.close()
  }
}

/**
 * Two connected in-memory byte streams.
 *
 * @returns the ends
 */
export function bytePipe(): [MemoryStream, MemoryStream] {
  return MemoryStream.pair()
}
