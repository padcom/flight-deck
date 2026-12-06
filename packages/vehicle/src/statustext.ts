// Long STATUSTEXT messages. A status text longer than the 50 bytes one STATUSTEXT carries is sent as chunks that share a
// non-zero `id`, numbered by `chunk_seq` from 0; a NUL in a chunk's text means it was the last (MAVLink common.xml,
// STATUSTEXT). An `id` of 0 is a message in one chunk.
//
// `StatusTextAssembler` joins the chunks, whatever order they arrive in and however they are interleaved with other
// messages (kept apart by system, component and id). It knows no clock: the caller passes the time, so it can be tested
// without waiting. `StatusTextReader` is that, on a `MavLinkConnection`.
import { type MavLinkConnection, type Received, StatusText, byteAt, readChars } from '@flight-deck/mavlink'

/** One status text, joined. */
export interface StatusMessage {
  /** The sender's system id. */
  system: number
  /** The sender's component id. */
  component: number
  /** MAV_SEVERITY, from the first chunk. */
  severity: number
  /** The text. */
  text: string
  /**
   * Whether chunks never arrived. `text` then stops at the first gap: what comes after it is not shown, as it would read
   * as if nothing was missing.
   */
  truncated: boolean
  /** How many chunks went into `text`. */
  chunks: number
}

/** One STATUSTEXT chunk, as `StatusTextAssembler.push` takes it. */
export interface StatusTextChunk {
  /** The sender's system id. */
  system: number
  /** The sender's component id. */
  component: number
  /** MAV_SEVERITY. */
  severity: number
  /** The message's id (0: a message in one chunk). */
  id: number
  /** The chunk's number, from 0. */
  chunkSeq: number
  /** The chunk's 50-byte text field, as it came off the wire (zeros past a shorter payload). */
  text: Uint8Array
}

/**
 * The bytes of a chunk's text field before its first NUL.
 *
 * @param text the field
 * @returns the bytes
 */
function chunkText(text: Uint8Array): Uint8Array {
  const n = text.indexOf(0)

  return text.slice(0, n < 0 ? text.length : n)
}

/**
 * Whether two byte arrays are the same.
 *
 * @param a one
 * @param b the other
 * @returns true when they are
 */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/**
 * The key of the entry of a map whose `at` is the least.
 *
 * @param entries the map
 * @param at when each entry is from
 * @returns the key, or -1 for an empty map
 */
function oldestKey<T>(entries: Map<number, T>, at: (v: T) => number): number {
  let oldest = -1
  let oldestAt = Infinity
  for (const [key, v] of entries) {
    if (at(v) < oldestAt) {
      oldest = key
      oldestAt = at(v)
    }
  }

  return oldest
}

/** What is remembered of a message that is over, to drop its late and repeated chunks. */
class Finished {
  /**
   * A finished message.
   *
   * @param at when it finished
   * @param first its chunk 0, or null if that never arrived
   */
  constructor(readonly at: number, readonly first: Uint8Array | null) {}
}

/** The chunks of one message that have arrived so far. */
class Pending {
  /** The chunks by number. */
  readonly parts = new Map<number, Uint8Array>()
  /** The sequence number of the chunk that said it was the last, or -1 while none has. */
  last = -1

  /**
   * A message.
   *
   * @param system the sender's system id
   * @param component the sender's component id
   * @param severity its MAV_SEVERITY
   * @param updated when a chunk last arrived (ms)
   */
  constructor(readonly system: number, readonly component: number, public severity: number, public updated: number) {}

  /**
   * Whether the last chunk is known and every chunk before it is here.
   *
   * @returns true when complete
   */
  complete(): boolean {
    return this.last >= 0 && Array.from({ length: this.last + 1 }, (_, i) => i).every(i => this.parts.has(i))
  }

  /**
   * Takes a chunk.
   *
   * @param chunk the chunk
   * @param part its text before the NUL
   * @param now the time (ms)
   */
  take(chunk: StatusTextChunk, part: Uint8Array, now: number): void {
    if (chunk.chunkSeq === 0) {
      this.severity = chunk.severity
    }
    this.parts.set(chunk.chunkSeq, part)

    // A NUL in the field: this chunk is the last.
    if (chunk.text.length > part.length) {
      this.last = this.last < 0 ? chunk.chunkSeq : Math.min(this.last, chunk.chunkSeq)
    }
    this.updated = now
  }

  /**
   * The chunks in a row from 0 (up to the last, when that is known).
   *
   * @returns the chunks
   */
  private inRow(): Uint8Array[] {
    const chunks: Uint8Array[] = []
    for (let i = 0; (this.last < 0 || i <= this.last) && this.parts.has(i); i++) {
      chunks.push(this.parts.get(i)!)
    }

    return chunks
  }

  /**
   * The message from the chunks in a row from 0 (up to the last, when that is known).
   *
   * @param truncated whether chunks never arrived
   * @returns the message
   */
  message(truncated: boolean): StatusMessage {
    const chunks = this.inRow()
    const size = chunks.reduce((n, part) => n + part.length, 0)
    const joined = new Uint8Array(size)
    let at = 0
    for (const part of chunks) {
      joined.set(part, at)
      at += part.length
    }
    // UTF-8 may be cut between two chunks, so it is decoded only now.
    const { system, component, severity } = this

    return { system, component, severity, text: readChars(joined, 0, size), truncated, chunks: chunks.length }
  }
}

/**
 * Whether a chunk of a message that is over is to be dropped: anything but a chunk 0 that differs from the old one's.
 *
 * @param over the message that is over
 * @param a the chunk
 * @returns true to drop it
 */
function stale(over: Finished, a: Arrival): boolean {
  return a.chunk.chunkSeq !== 0 || over.first === null || sameBytes(over.first, a.part)
}

/** A chunk being taken in. */
interface Arrival {
  /** Its message's key (system, component and id). */
  key: number
  /** The chunk. */
  chunk: StatusTextChunk
  /** Its text before the NUL. */
  part: Uint8Array
  /** The time (ms). */
  now: number
  /** The messages it finishes. */
  out: StatusMessage[]
}

/** Joins STATUSTEXT chunks into messages. */
export class StatusTextAssembler {
  private readonly pending = new Map<number, Pending>()
  /** Messages that finished (whole, or given up on) in the last `timeoutMs`, by key. */
  private readonly finished = new Map<number, Finished>()

  /**
   * An assembler.
   *
   * @param timeoutMs how long a message may go without a new chunk before it is delivered as truncated (ms)
   * @param maxPending how many incomplete messages are kept; past that the oldest is delivered as truncated
   */
  constructor(readonly timeoutMs = 1000, readonly maxPending = 64) {}

  /**
   * One STATUSTEXT chunk. Returns the messages it finishes: this one, and any older message it pushes out.
   *
   * @param chunk the chunk
   * @param now the time (ms)
   * @returns the messages finished
   */
  push(chunk: StatusTextChunk, now: number): StatusMessage[] {
    const part = chunkText(chunk.text)
    if (chunk.id === 0) {
      // A message of its own.
      const single = new Pending(chunk.system, chunk.component, chunk.severity, now)
      single.parts.set(0, part)
      single.last = 0

      return [single.message(false)]
    }
    this.forgetOld(now)
    const key = (chunk.system * 256 + chunk.component) * 65536 + chunk.id
    const a: Arrival = { key, chunk, part, now, out: [] }
    const p = this.isOver(a) ? null : this.pendingFor(a)
    if (p !== null) {
      this.add(a, p)
    }

    return a.out
  }

  /**
   * Whether a chunk belongs to a message that is over. A late chunk, or one repeated (a retransmit, a second link), is
   * dropped; only a chunk 0 that differs from the old message's starts a new one (and the old one is forgotten).
   *
   * @param a the chunk
   * @returns true to drop the chunk
   */
  private isOver(a: Arrival): boolean {
    const over = this.finished.get(a.key)
    if (over === undefined) {
      return false
    }
    const drop = stale(over, a)
    if (!drop) {
      this.finished.delete(a.key)
    }

    return drop
  }

  /**
   * The message a chunk belongs to, made when there is none (pushing the oldest out when too many wait).
   *
   * @param a the chunk
   * @returns the message, or null when the chunk is a repeat
   */
  private pendingFor(a: Arrival): Pending | null {
    const found = this.pending.get(a.key)
    if (found === undefined) {
      return this.start(a)
    }
    const first = found.parts.get(0)
    if (a.chunk.chunkSeq !== 0 || first === undefined) {
      return found
    }

    return this.restart(a, found, first)
  }

  /**
   * A chunk 0 for a message that has one already.
   *
   * @param a the chunk
   * @param found the message
   * @param first its chunk 0
   * @returns a new message, or null when the chunk is a repeat
   */
  private restart(a: Arrival, found: Pending, first: Uint8Array): Pending | null {
    if (sameBytes(first, a.part)) {
      // Chunk 0 again, as it was: a repeat, not a new message.
      return null
    }
    // The id came round again with a new chunk 0: the old message will not get its other chunks now. (The key is not
    // remembered as finished: the new message is using it.)
    a.out.push(found.message(true))
    this.pending.delete(a.key)

    return this.start(a)
  }

  /**
   * A new message for a chunk.
   *
   * @param a its first chunk to arrive
   * @returns the message
   */
  private start(a: Arrival): Pending {
    if (this.pending.size >= this.maxPending) {
      a.out.push(this.evictOldest(a.now))
    }
    const p = new Pending(a.chunk.system, a.chunk.component, a.chunk.severity, a.now)
    this.pending.set(a.key, p)

    return p
  }

  /**
   * Adds a chunk to its message, delivering the message when it is complete.
   *
   * @param a the chunk
   * @param p the message
   */
  private add(a: Arrival, p: Pending): void {
    p.take(a.chunk, a.part, a.now)

    if (p.complete()) {
      a.out.push(p.message(false))
      this.remember(a.key, p, a.now)
      this.pending.delete(a.key)
    }
  }

  /**
   * The messages that have waited `timeoutMs` for a chunk, as truncated.
   *
   * @param now the time (ms)
   * @returns the messages
   */
  expire(now: number): StatusMessage[] {
    this.forgetOld(now)
    const keys = [...this.pending].filter(([, p]) => now - p.updated >= this.timeoutMs).map(([key]) => key)

    return this.deliver(keys, now)
  }

  /**
   * Everything still incomplete, as truncated (the link is closing).
   *
   * @returns the messages
   */
  flush(): StatusMessage[] {
    return this.deliver([...this.pending.keys()], -1)
  }

  /**
   * How many messages are waiting for chunks.
   *
   * @returns the count
   */
  waiting(): number {
    return this.pending.size
  }

  /**
   * How many finished messages are remembered, to drop their late chunks.
   *
   * @returns the count
   */
  remembered(): number {
    return this.finished.size
  }

  /**
   * Gives up on the messages under `keys`, delivering them as truncated.
   *
   * @param keys the keys
   * @param now the time (ms; -1: don't remember them)
   * @returns the messages
   */
  private deliver(keys: number[], now: number): StatusMessage[] {
    return keys.map(key => {
      const p = this.pending.get(key)!
      if (now >= 0) {
        this.remember(key, p, now)
      }
      this.pending.delete(key)

      return p.message(true)
    })
  }

  /**
   * Gives up on the message that waited longest.
   *
   * @param now the time (ms)
   * @returns it, as truncated
   */
  private evictOldest(now: number): StatusMessage {
    const oldest = oldestKey(this.pending, p => p.updated)
    const p = this.pending.get(oldest)!
    this.remember(oldest, p, now)
    this.pending.delete(oldest)

    return p.message(true)
  }

  /**
   * Notes that the message under `key` is over, for `timeoutMs`. At most 256 are kept.
   *
   * @param key the key
   * @param p the message
   * @param now the time (ms)
   */
  private remember(key: number, p: Pending, now: number): void {
    this.finished.set(key, new Finished(now, p.parts.get(0) ?? null))

    if (this.finished.size > 256) {
      this.finished.delete(oldestKey(this.finished, f => f.at))
    }
  }

  /**
   * Forgets the messages that finished `timeoutMs` ago or more.
   *
   * @param now the time (ms)
   */
  private forgetOld(now: number): void {
    for (const [key, f] of [...this.finished]) {
      if (now - f.at >= this.timeoutMs) {
        this.finished.delete(key)
      }
    }
  }
}

/**
 * Hands a connection's status texts to its handlers, long ones joined. Needs `conn.run()` to be running. An incomplete
 * message is delivered, truncated, `timeoutMs` after its last chunk.
 */
export class StatusTextReader {
  private readonly assembler: StatusTextAssembler
  private readonly handlers: ((m: StatusMessage) => void)[] = []
  private readonly listener: number
  private timer?: ReturnType<typeof setInterval>

  /**
   * Starts listening.
   *
   * @param conn the connection
   * @param timeoutMs how long an incomplete message waits for a chunk
   */
  constructor(private readonly conn: MavLinkConnection, timeoutMs = 1000) {
    this.assembler = new StatusTextAssembler(timeoutMs)
    this.listener = conn.on(r => this.arrived(r))
    this.timer = setInterval(() => this.sweep(), Math.max(timeoutMs / 4, 5))
  }

  /**
   * Calls `handler` with every status text from now on.
   *
   * @param handler the handler
   */
  onMessage(handler: (m: StatusMessage) => void): void {
    this.handlers.push(handler)
  }

  /** Stops listening; what is still waiting for chunks is delivered, truncated. */
  stop(): void {
    this.conn.off(this.listener)
    clearInterval(this.timer)
    delete this.timer
    this.hand(this.assembler.flush())
  }

  /**
   * Takes a STATUSTEXT.
   *
   * @param r a message
   */
  private arrived(r: Received): void {
    const m = r.message
    if (m instanceof StatusText) {
      // The text field is read from the wire bytes: a UTF-8 character can be cut between chunks.
      const text = Uint8Array.from({ length: 50 }, (_, i) => byteAt(r.packet.payload, 1 + i))
      const { sysid: system, compid: component } = r.packet.header
      const chunk = { system, component, severity: m.severity, id: m.id, chunkSeq: m.chunkSeq, text }
      this.hand(this.assembler.push(chunk, Date.now()))
    }
  }

  /** Delivers what waited too long. */
  private sweep(): void {
    this.hand(this.assembler.expire(Date.now()))
  }

  /**
   * Hands messages to the handlers.
   *
   * @param messages the messages
   */
  private hand(messages: StatusMessage[]): void {
    for (const m of messages) {
      for (const h of this.handlers) {
        h(m)
      }
    }
  }
}

/**
 * The 50-byte text fields a vehicle sends `text` in, as ArduPilot does: cut every 50 bytes of its UTF-8, wherever that
 * falls, so a character can be cut in two. The last has a NUL (an extra, empty one when the text fills its last chunk
 * exactly). A text that fits one field is that one field.
 *
 * @param text the text
 * @returns the fields
 */
export function statusTextFields(text: string): Uint8Array[] {
  const bytes = new TextEncoder().encode(text)
  const count = Math.floor(bytes.length / 50) + 1

  return Array.from({ length: count }, (_, k) => {
    const field = new Uint8Array(50)
    field.set(bytes.subarray(k * 50, k * 50 + 50), 0)

    return field
  })
}

/**
 * A status text as the STATUSTEXT messages a vehicle sends: up to 50 bytes of text each, numbered from 0. A text that
 * fits one message has `id` 0; a longer one has `id`.
 *
 * A STATUSTEXT holds its text as a string, so it cannot carry half a UTF-8 character. A text with a character across a
 * 50-byte boundary (which a real vehicle may send, see `statusTextFields`) is refused (an Error).
 *
 * @param severity the MAV_SEVERITY
 * @param text the text
 * @param id the id of a text of several chunks
 * @returns the messages
 */
export function splitStatusText(severity: number, text: string, id: number): StatusText[] {
  const fields = statusTextFields(text)

  return fields.map((field, seq) => {
    const chunk = new StatusText()
    chunk.severity = severity
    chunk.text = readChars(field, 0, 50)

    if (new TextEncoder().encode(chunk.text).length !== chunkText(field).length) {
      throw new Error(`a character of the text is cut by the 50-byte boundary of chunk ${seq}`)
    }
    if (fields.length > 1) {
      chunk.id = id
      chunk.chunkSeq = seq
    }

    return chunk
  })
}
