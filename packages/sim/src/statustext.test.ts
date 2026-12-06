// Long STATUSTEXT messages: the assembler with chunks in every order, and the reader on a connection with a simulated
// autopilot.
import { expect, it } from 'vitest'
import { MavLinkConnection, MavLinkPacketParser, MemoryStream, byteAt, delay, fromHex } from '@flight-deck/mavlink'
import {
  type StatusMessage, StatusTextAssembler, type StatusTextChunk, StatusTextReader, splitStatusText, statusTextFields,
} from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

/**
 * The 50-byte text field of a chunk that starts at `from` of `bytes` (cut at 50, NUL-padded).
 *
 * @param bytes the text
 * @param from where the chunk starts
 * @returns the field
 */
function field(bytes: Uint8Array, from: number): Uint8Array {
  const f = new Uint8Array(50)
  f.set(bytes.subarray(from, from + 50), 0)

  return f
}

/**
 * The chunks a vehicle sends for `bytes`: 50 bytes each; the last has a NUL, in an extra empty chunk if the text fills its
 * last chunk exactly.
 *
 * @param bytes the text
 * @returns the fields
 */
function fields(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  for (let at = 0; at <= bytes.length; at += 50) {
    out.push(field(bytes, at))
  }

  return out
}

/**
 * The UTF-8 of a text.
 *
 * @param s the text
 * @returns the bytes
 */
function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s)
}

/**
 * Messages, as text.
 *
 * @param messages the messages
 * @returns the text
 */
function show(messages: StatusMessage[]): string {
  return messages
    .map(m => `${m.system}/${m.component} sev ${m.severity} ${m.truncated ? 'truncated' : 'whole'} ${m.chunks}: ${m.text}`)
    .join(' | ')
}

/**
 * A chunk from 1/1 (the assembler's `push` takes the fields Pikoc passed one by one as an object).
 *
 * @param id the message id
 * @param chunkSeq the chunk number
 * @param text the 50-byte field
 * @param severity the MAV_SEVERITY
 * @returns the chunk
 */
function c(id: number, chunkSeq: number, text: Uint8Array, severity = 4): StatusTextChunk {
  return { system: 1, component: 1, severity, id, chunkSeq, text }
}

const A50 = 'A'.repeat(50)
const B50 = 'B'.repeat(50)
const C20 = 'C'.repeat(20)
const C50 = 'C'.repeat(50)

it('delivers a text in one chunk (id 0) at once', () => {
  const a = new StatusTextAssembler()
  // id 0: the message is this chunk, now.
  expect(show(a.push(c(0, 0, field(utf8('Arming motors'), 0), 6), 100))).toBe('1/1 sev 6 whole 1: Arming motors')
  expect(a.waiting()).toBe(0)
})

it('joins chunks that arrive in order', () => {
  const a = new StatusTextAssembler()
  const f = fields(utf8(A50 + B50 + C20))
  expect(f.length).toBe(3)
  expect(show(a.push(c(77, 0, f[0]!), 0))).toBe('')
  expect(show(a.push(c(77, 1, f[1]!), 1))).toBe('')
  expect(a.waiting()).toBe(1)
  expect(show(a.push(c(77, 2, f[2]!), 2))).toBe(`1/1 sev 4 whole 3: ${A50}${B50}${C20}`)
  expect(a.waiting()).toBe(0)
})

it('joins chunks that arrive out of order, the last first', () => {
  const a = new StatusTextAssembler()
  const f = fields(utf8(A50 + B50 + C20))
  // The last chunk first: it says how long the message is, but not that it is whole.
  expect(show(a.push(c(77, 2, f[2]!), 0))).toBe('')
  expect(show(a.push(c(77, 0, f[0]!), 1))).toBe('')
  expect(show(a.push(c(77, 1, f[1]!), 2))).toBe(`1/1 sev 4 whole 3: ${A50}${B50}${C20}`)
})

it('ends a text that fills its last chunk with the empty chunk', () => {
  const a = new StatusTextAssembler()
  // 100 bytes: no NUL in either chunk, so a third, empty one ends the message.
  const f = fields(utf8(A50 + B50))
  expect(f.length).toBe(3)
  expect(show(a.push(c(9, 0, f[0]!, 5), 0))).toBe('')
  expect(show(a.push(c(9, 1, f[1]!, 5), 0))).toBe('')
  expect(show(a.push(c(9, 2, f[2]!, 5), 0))).toBe(`1/1 sev 5 whole 3: ${A50}${B50}`)
})

it('delivers a message with a lost chunk after the timeout, truncated at the gap', () => {
  const a = new StatusTextAssembler(500)
  const f = fields(utf8(A50 + B50 + C20))
  expect(show(a.push(c(12, 0, f[0]!, 3), 1000))).toBe('')
  // Chunk 1 never arrives.
  expect(show(a.push(c(12, 2, f[2]!, 3), 1100))).toBe('')
  expect(show(a.expire(1599))).toBe('')
  // 500 ms after the last chunk: what is certain, marked, and nothing after the gap.
  expect(show(a.expire(1600))).toBe(`1/1 sev 3 truncated 1: ${A50}`)
  expect(a.waiting()).toBe(0)
  expect(show(a.expire(5000))).toBe('')
})

it('reports a message whose first chunk was lost, with no text', () => {
  const a = new StatusTextAssembler(500)
  const f = fields(utf8(A50 + B50 + C20))
  a.push(c(12, 1, f[1]!, 3), 0)
  a.push(c(12, 2, f[2]!, 3), 0)
  // Without chunk 0 there is no text that can be trusted; the loss is still reported.
  expect(show(a.expire(500))).toBe('1/1 sev 3 truncated 0: ')
})

it('keeps messages apart by component and id when they are interleaved', () => {
  const a = new StatusTextAssembler()
  const one = fields(utf8(A50 + C20))
  const two = fields(utf8(B50 + C20))
  // The same id from two components, and a second id from the first, all at once.
  expect(show(a.push(c(5, 0, one[0]!), 0))).toBe('')
  expect(show(a.push({ ...c(5, 0, two[0]!, 6), component: 100 }, 0))).toBe('')
  expect(show(a.push(c(6, 0, field(utf8(C20 + C20 + C20), 0), 2), 0))).toBe('')
  expect(a.waiting()).toBe(3)
  expect(show(a.push({ ...c(5, 1, two[1]!, 6), component: 100 }, 0))).toBe(`1/100 sev 6 whole 2: ${B50}${C20}`)
  expect(show(a.push(c(5, 1, one[1]!), 0))).toBe(`1/1 sev 4 whole 2: ${A50}${C20}`)
  expect(a.waiting()).toBe(1)
  // The third message only ever got the 50 bytes of its first chunk.
  expect(show(a.expire(1000))).toBe(`1/1 sev 2 truncated 1: ${C50}`)
})

it('starts again when an id is used again after the message finished', () => {
  const a = new StatusTextAssembler()
  const first = fields(utf8(A50 + C20))
  const second = fields(utf8(B50 + C20))
  a.push(c(5, 0, first[0]!), 0)
  expect(show(a.push(c(5, 1, first[1]!), 0))).toBe(`1/1 sev 4 whole 2: ${A50}${C20}`)
  a.push(c(5, 0, second[0]!), 10)
  expect(show(a.push(c(5, 1, second[1]!), 10))).toBe(`1/1 sev 4 whole 2: ${B50}${C20}`)
})

it('gives up on a message when its id restarts at chunk 0', () => {
  const a = new StatusTextAssembler()
  const first = fields(utf8(A50 + A50 + C20))
  const second = fields(utf8(B50 + C20))
  a.push(c(5, 0, first[0]!), 0)
  // The id comes round with a new chunk 0: the first message is given up on, truncated, and the new one starts.
  expect(show(a.push(c(5, 0, second[0]!, 6), 5))).toBe(`1/1 sev 4 truncated 1: ${A50}`)
  expect(show(a.push(c(5, 1, second[1]!, 6), 6))).toBe(`1/1 sev 6 whole 2: ${B50}${C20}`)
})

it('takes a repeated chunk as no more than one', () => {
  const a = new StatusTextAssembler()
  const f = fields(utf8(A50 + C20))
  expect(show(a.push(c(5, 1, f[1]!), 0))).toBe('')
  expect(show(a.push(c(5, 1, f[1]!), 1))).toBe('')
  // Chunk 1 came twice and counts once.
  expect(show(a.push(c(5, 0, f[0]!), 2))).toBe(`1/1 sev 4 whole 2: ${A50}${C20}`)
  expect(a.waiting()).toBe(0)
})

it('takes a repeated chunk 0 in the middle of a message as a repeat', () => {
  const a = new StatusTextAssembler()
  const f = fields(utf8(A50 + B50 + C20))
  // 0, 1, 0, 2: the second 0 is a repeat (a retransmit, or the other of two links), not the id coming round.
  expect(show(a.push(c(5, 0, f[0]!), 0))).toBe('')
  expect(show(a.push(c(5, 1, f[1]!), 1))).toBe('')
  expect(show(a.push(c(5, 0, f[0]!), 2))).toBe('')
  expect(a.waiting()).toBe(1)
  expect(show(a.push(c(5, 2, f[2]!), 3))).toBe(`1/1 sev 4 whole 3: ${A50}${B50}${C20}`)
  expect(a.waiting()).toBe(0)
})

it('drops late and repeated chunks of a message that finished', () => {
  const a = new StatusTextAssembler(500)
  const f = fields(utf8(A50 + C20))
  a.push(c(5, 0, f[0]!), 0)
  expect(show(a.push(c(5, 1, f[1]!), 1))).toBe(`1/1 sev 4 whole 2: ${A50}${C20}`)
  expect(a.remembered()).toBe(1)
  // Both again, and the last one on its own: nothing is waiting afterwards, so nothing comes out later.
  expect(show(a.push(c(5, 1, f[1]!), 100))).toBe('')
  expect(show(a.push(c(5, 0, f[0]!), 101))).toBe('')
  expect(a.waiting()).toBe(0)
  expect(show(a.expire(5000))).toBe('')
  // The memory lasts the timeout and is then forgotten.
  expect(a.remembered()).toBe(0)
})

it('drops the late chunks of a message that timed out', () => {
  const a = new StatusTextAssembler(500)
  const f = fields(utf8(A50 + B50 + C20))
  a.push(c(5, 0, f[0]!), 0)
  expect(show(a.expire(500))).toBe(`1/1 sev 4 truncated 1: ${A50}`)
  // The chunks that were late arrive: they would have started a message that is delivered later, empty.
  expect(show(a.push(c(5, 1, f[1]!), 600))).toBe('')
  expect(show(a.push(c(5, 2, f[2]!), 601))).toBe('')
  expect(a.waiting()).toBe(0)
  expect(show(a.expire(5000))).toBe('')
})

it('lets a new message with a different chunk 0 use a finished id', () => {
  const a = new StatusTextAssembler(500)
  const first = fields(utf8(A50 + C20))
  const second = fields(utf8(B50 + C20))
  a.push(c(5, 0, first[0]!), 0)
  a.push(c(5, 1, first[1]!), 0)
  // A chunk 0 that differs from the finished message's is a new message, even inside the timeout.
  a.push(c(5, 0, second[0]!), 10)
  expect(show(a.push(c(5, 1, second[1]!), 11))).toBe(`1/1 sev 4 whole 2: ${B50}${C20}`)
})

it('remembers a bounded number of finished messages', () => {
  const a = new StatusTextAssembler(1_000_000)
  const f = fields(utf8(A50 + C20))
  for (let id = 1; id <= 400; id++) {
    a.push(c(id, 0, f[0]!), id)
    a.push(c(id, 1, f[1]!), id)
  }
  expect(a.remembered()).toBe(256)
})

it('cuts a text every 50 bytes as a vehicle does, even through a character', () => {
  // 49 ASCII bytes and "é": the 50-byte boundary falls in the middle of the character.
  const fs = statusTextFields(`${'x'.repeat(49)}é end`)
  expect(fs.length).toBe(2)
  expect(fs[0]![49]).toBe(0xC3)
  expect(fs[1]![0]).toBe(0xA9)
  const a = new StatusTextAssembler()
  expect(show(a.push(c(3, 0, fs[0]!, 6), 0))).toBe('')
  expect(show(a.push(c(3, 1, fs[1]!, 6), 0))).toBe(`1/1 sev 6 whole 2: ${'x'.repeat(49)}é end`)
})

it('refuses to make half a character into a STATUSTEXT', () => {
  // A STATUSTEXT holds a string, so it can't carry half of "é"; it must not turn into U+FFFD quietly.
  expect(() => splitStatusText(6, `${'x'.repeat(49)}é end`, 3))
    .toThrow('a character of the text is cut by the 50-byte boundary of chunk 0')
  // Multibyte text that doesn't straddle a boundary is fine: 48 bytes, then "é" (bytes 48 and 49).
  const ok = splitStatusText(6, `${'x'.repeat(48)}éé end`, 3)
  expect(ok.map(m => `${m.id}/${m.chunkSeq}:${m.text}`).join(',')).toBe(`3/0:${'x'.repeat(48)}é,3/1:é end`)
})

it('joins UTF-8 that was cut between chunks', () => {
  const a = new StatusTextAssembler()
  // 49 ASCII bytes and then "é" (two bytes): the first chunk ends in half a character.
  const text = `${'x'.repeat(49)}é end`
  const bytes = utf8(text)
  expect(bytes.length).toBe(55)
  const f = fields(bytes)
  expect(show(a.push(c(3, 1, f[1]!, 6), 0))).toBe('')
  expect(show(a.push(c(3, 0, f[0]!, 6), 0))).toBe(`1/1 sev 6 whole 2: ${text}`)
})

it('keeps a bounded number of messages waiting', () => {
  const a = new StatusTextAssembler(1000, 2)
  const f = fields(utf8(A50 + C20))
  a.push(c(1, 0, f[0]!), 10)
  a.push(c(2, 0, f[0]!), 20)
  // A third incomplete message pushes the oldest out, truncated.
  expect(show(a.push(c(3, 0, f[0]!), 30))).toBe(`1/1 sev 4 truncated 1: ${A50}`)
  expect(a.waiting()).toBe(2)
  expect(show(a.flush())).toBe(`1/1 sev 4 truncated 1: ${A50} | 1/1 sev 4 truncated 1: ${A50}`)
  expect(a.waiting()).toBe(0)
})

/**
 * The text field of a STATUSTEXT payload.
 *
 * @param payload the payload
 * @returns the 50 bytes
 */
function textOf(payload: Uint8Array): Uint8Array {
  return Uint8Array.from({ length: 50 }, (_, i) => byteAt(payload, 1 + i))
}

/**
 * The chunk of a STATUSTEXT frame, with the id and chunk number given.
 *
 * @param frame the frame, as hex
 * @param id the message id
 * @param chunkSeq the chunk number
 * @returns the chunk
 */
function chunkOf(frame: string, id: number, chunkSeq: number): StatusTextChunk {
  const p = new MavLinkPacketParser().parse(fromHex(frame))

  return {
    system: p.header.sysid, component: p.header.compid, severity: byteAt(p.payload, 0), id, chunkSeq, text: textOf(p.payload),
  }
}

it('reads node-mavlink\'s STATUSTEXT frames (MAVLink 1 whole, MAVLink 2 as a lone last chunk)', () => {
  // node-mavlink 2.3.0's own frames (the STATUSTEXT interop case): MAVLink 1 has no id or chunk_seq, so the text is whole;
  // MAVLink 2 carries them.
  const v1 = chunkOf(
    'fe332f5a16fdce44687748424a644e6b50316e586d7146535f79354f6e59737500000000000000000000000000000000000000000000000000cd2f',
    0,
    0,
  )
  const a = new StatusTextAssembler()
  expect(show(a.push(v1, 0))).toBe('90/22 sev 206 whole 1: DhwHBJdNkP1nXmqFS_y5OnYsu')
  // The v2 frame says it is chunk 220 of message 43633 and has a NUL: the last chunk of a message whose other 220 chunks
  // never came.
  const v2 = chunkOf(
    'fd3600002f5a16fd0000ce44687748424a644e6b50316e586d7146535f79354f6e597375'
    + '0000000000000000000000000000000000000000000000000071aadcde67',
    43633,
    220,
  )
  expect(show(a.push(v2, 0))).toBe('')
  expect(show(a.expire(1000))).toBe('90/22 sev 206 truncated 0: ')
})

it('splits a text into the chunks a vehicle sends', () => {
  expect(splitStatusText(6, 'short', 9).map(m => `${m.id}/${m.chunkSeq}:${m.text}`).join(',')).toBe('0/0:short')
  expect(splitStatusText(6, A50 + B50 + C20, 9).map(m => `${m.id}/${m.chunkSeq}:${m.text.length}`).join(','))
    .toBe('9/0:50,9/1:50,9/2:20')
  // Filling its last chunk exactly, it gets an empty one to say it ended.
  expect(splitStatusText(6, A50 + B50, 9).map(m => `${m.id}/${m.chunkSeq}:${m.text.length}`).join(','))
    .toBe('9/0:50,9/1:50,9/2:0')
})

/** A simulated autopilot (not ticking, its connection running) and a ground station with a status text reader. */
class Rig {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station. */
  readonly gcs: MavLinkConnection
  /** The reader. */
  readonly reader: StatusTextReader
  /** What the reader delivered. */
  readonly heard: string[] = []

  /**
   * A rig, running.
   *
   * @param timeoutMs how long the reader waits for a chunk
   */
  constructor(timeoutMs: number) {
    const ends = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(ends[1])
    this.gcs = new MavLinkConnection(ends[0])
    this.reader = new StatusTextReader(this.gcs, timeoutMs)
    this.reader.onMessage((m: StatusMessage) => {
      this.heard.push(show([m]))
    })
    void this.gcs.run()
    void this.sim.conn.run()
  }
}

it('reads from a connection: out of order, interleaved with a short text, and a lost chunk', async () => {
  const rig = new Rig(60)
  const chunks = splitStatusText(4, A50 + B50 + C20, 31)
  // Out of order, and one text in a single chunk in between.
  await rig.sim.conn.send(chunks[2]!)
  await rig.sim.conn.send(splitStatusText(6, 'Arming motors', 0)[0]!)
  await rig.sim.conn.send(chunks[0]!)
  await rig.sim.conn.send(chunks[1]!)
  await delay(20)
  expect(rig.heard.join(' | ')).toBe(`1/1 sev 6 whole 1: Arming motors | 1/1 sev 4 whole 3: ${A50}${B50}${C20}`)
  // One that loses its middle chunk is delivered after the timeout, truncated.
  const lossy = splitStatusText(3, A50 + B50 + C20, 32)
  await rig.sim.conn.send(lossy[0]!)
  await rig.sim.conn.send(lossy[2]!)
  await delay(20)
  expect(rig.heard.length).toBe(2)
  await delay(150)
  rig.reader.stop()
  rig.gcs.close()
  expect(rig.heard[2]).toBe(`1/1 sev 3 truncated 1: ${A50}`)
  expect(rig.heard.length).toBe(3)
})

it('delivers what is waiting when the reader stops', async () => {
  const rig = new Rig(60_000)
  await rig.sim.conn.send(splitStatusText(3, A50 + B50 + C20, 40)[0]!)
  await delay(20)
  expect(rig.heard.length).toBe(0)
  rig.reader.stop()
  rig.gcs.close()
  expect(rig.heard.join('')).toBe(`1/1 sev 3 truncated 1: ${A50}`)
})
