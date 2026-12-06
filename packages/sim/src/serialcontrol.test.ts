// SERIAL_CONTROL as a byte stream, against the simulated vehicle's shell and serial ports.
import {
  type ByteStream, MavLinkConnection, MemoryStream, SerialControlDev, SerialControlFlag, delay, withTimeout,
} from '@flight-deck/mavlink'
import {
  SERIAL_CONTROL_BYTES, SERIAL_RELEASE_TRIES, SerialControlError, SerialControlStream,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SIM_SHELL_PROMPT } from './simserial'
import { SimulatedAutopilot } from './simulator'

/** The ground station's end of the link, whose writes can be made to fail. */
class FlakyStream implements ByteStream {
  /** How many of the next writes fail (counted down); -1: all of them. */
  failWrites = 0

  /**
   * A link.
   *
   * @param inner the end it is
   */
  constructor(readonly inner: ByteStream) {}

  /**
   * The next bytes.
   *
   * @returns them, or null at the end
   */
  read(): Promise<Uint8Array | null> {
    return this.inner.read()
  }

  /**
   * Writes, or fails to.
   *
   * @param bytes what to write
   */
  async write(bytes: Uint8Array): Promise<void> {
    if (this.failWrites !== 0) {
      this.failWrites -= this.failWrites > 0 ? 1 : 0
      throw new Error('the link is down')
    }
    await this.inner.write(bytes)
  }

  /** Ends the link. */
  close(): void {
    this.inner.close()
  }
}

/** A ground station and a simulated vehicle (system 1, component 1) on a link that can fail. */
class Rig {
  readonly sim: SimulatedAutopilot
  readonly link: FlakyStream
  readonly gcs: MavLinkConnection

  /** Connects the two and starts them. */
  constructor() {
    const [gcsEnd, simEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(simEnd)
    this.link = new FlakyStream(gcsEnd)
    this.gcs = new MavLinkConnection(this.link)
    void this.gcs.run()
    this.sim.start(1000)
  }

  /**
   * A stream to a device of the vehicle.
   *
   * @param device the device
   * @param baudrate its speed (0: as it is)
   * @param pollMs how often to poll
   * @returns the stream
   */
  open(device: number, baudrate = 0, pollMs = 20): SerialControlStream {
    return new SerialControlStream(this.gcs, { system: 1, component: 1 }, { device, baudrate, pollMs })
  }

  /** Stops the two. */
  close(): void {
    this.sim.stop()
    this.gcs.close()
  }
}

/**
 * The next chunk of `stream`, or null when it ended or nothing came for `quietMs`.
 *
 * @param stream the stream
 * @param quietMs how long to wait
 * @returns the chunk
 */
async function nextChunk(stream: ByteStream, quietMs: number): Promise<Uint8Array | null> {
  try {
    return await withTimeout(stream.read(), quietMs)
  } catch {
    return null
  }
}

/**
 * What `stream` gives until `count` bytes have come or nothing comes for `quietMs`.
 *
 * @param stream the stream
 * @param count how many bytes
 * @param quietMs how long a silence ends it
 * @returns the bytes
 */
async function readBytes(stream: ByteStream, count: number, quietMs = 500): Promise<number[]> {
  const got: number[] = []
  while (got.length < count) {
    // eslint-disable-next-line no-await-in-loop -- one read after the other
    const chunk = await nextChunk(stream, quietMs)
    if (chunk === null) {
      return got
    }
    got.push(...chunk)
  }

  return got
}

/**
 * What `stream` gives as text, until it holds `until` or nothing comes for `quietMs`.
 *
 * @param stream the stream
 * @param until the text that ends it
 * @param quietMs how long a silence ends it
 * @returns the text
 */
async function readText(stream: ByteStream, until: string, quietMs = 500): Promise<string> {
  let text = ''
  while (!text.includes(until)) {
    // eslint-disable-next-line no-await-in-loop -- one read after the other
    const chunk = await nextChunk(stream, quietMs)
    if (chunk === null) {
      return text
    }
    text += new TextDecoder().decode(chunk)
  }

  return text
}

/**
 * Bytes that are easy to check.
 *
 * @param n how many
 * @returns them
 */
function pattern(n: number): Uint8Array {
  return Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xFF)
}

/**
 * Text as bytes.
 *
 * @param s the text
 * @returns the bytes
 */
function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s)
}

/**
 * The code of what `work` threw, or '' when it did not.
 *
 * @param work what to wait for
 * @returns the code of a SerialControlError, the message of another error
 */
async function failureOf(work: Promise<void>): Promise<string> {
  try {
    await work
  } catch (error) {
    return error instanceof SerialControlError ? error.code : (error as Error).message
  }

  return ''
}

it('echoes through the shell', async () => {
  const rig = new Rig()
  const shell = rig.open(SerialControlDev.DEV_SHELL)
  await shell.write(utf8('echo hello pikoc\n'))
  const out = await readText(shell, `hello pikoc\r\n${SIM_SHELL_PROMPT}`)
  await shell.release()
  rig.close()
  expect(out).toBe(`echo hello pikoc\nhello pikoc\r\n${SIM_SHELL_PROMPT}`)
})

it('runs commands one after the other', async () => {
  const rig = new Rig()
  const shell = rig.open(SerialControlDev.DEV_SHELL)
  await shell.write(utf8('ver\n'))
  const first = await readText(shell, SIM_SHELL_PROMPT)
  await shell.write(utf8('reboot now\n'))
  const second = await readText(shell, SIM_SHELL_PROMPT)
  await shell.release()
  rig.close()
  expect(first).toBe(`ver\nSimulatedAutopilot\r\n${SIM_SHELL_PROMPT}`)
  expect(second).toBe(`reboot now\nreboot: command not found\r\n${SIM_SHELL_PROMPT}`)
})

it('sends a long line in messages of 70 bytes, and reads an answer longer than one', async () => {
  const rig = new Rig()
  const shell = rig.open(SerialControlDev.DEV_SHELL)
  // 5 + 150 + 1 = 156 bytes: three messages (70, 70, 16), and the answer is longer than one too
  const words = 'x'.repeat(150)
  await shell.write(utf8(`echo ${words}\n`))
  const out = await readText(shell, `${words}\r\n${SIM_SHELL_PROMPT}`)
  await shell.release()
  rig.close()
  expect(out).toBe(`echo ${words}\n${words}\r\n${SIM_SHELL_PROMPT}`)
  expect(rig.sim.serial.biggest).toBe(SERIAL_CONTROL_BYTES)
})

it('echoes 500 bytes through a loopback plug', async () => {
  const rig = new Rig()
  const port = rig.open(SerialControlDev.SERIAL2)
  const data = pattern(500)
  await port.write(data)
  const back = await readBytes(port, data.length)
  await port.release()
  rig.close()
  expect(back.length).toBe(500)
  expect(back).toEqual([...data])
  expect(rig.sim.serial.biggest).toBe(SERIAL_CONTROL_BYTES)
  expect(port.received).toBe(500)
})

it('flags each message: RESPOND | EXCLUSIVE, MULTI on a poll and on the last chunk, nothing on the release', async () => {
  const rig = new Rig()
  // no polls in the way (a poll every 10 s): what is seen is the first poll, the chunks and the release
  const port = new SerialControlStream(rig.gcs, { system: 1, component: 1 }, { device: SerialControlDev.SERIAL1, pollMs: 10_000 })
  await port.write(pattern(150))
  await port.release()
  await delay(50)
  rig.close()
  const R = SerialControlFlag.RESPOND
  const E = SerialControlFlag.EXCLUSIVE
  const M = SerialControlFlag.MULTI
  expect(rig.sim.serial.flags.map(f => `${f}`).join(',')).toBe(`${R | E | M},${R | E},${R | E},${R | E | M},0`)
  expect(rig.sim.serial.releases).toBe(1)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL1)).toBe(false)
})

it('polls for what the device says by itself', async () => {
  const rig = new Rig()
  const gps = rig.open(SerialControlDev.DEV_GPS1, 0, 20)
  await delay(60)
  rig.sim.serial.feed(SerialControlDev.DEV_GPS1, pattern(100))
  const got = await readBytes(gps, 100)
  await gps.release()
  rig.close()
  expect(got.length).toBe(100)
  expect(gps.polls > 1).toBe(true)
  expect(rig.sim.serial.exclusive(SerialControlDev.DEV_GPS1)).toBe(false)
})

it('sets the baud rate once, and only when given', async () => {
  const rig = new Rig()
  const port = rig.open(SerialControlDev.SERIAL3, 57600)
  await port.write(pattern(10))
  await readBytes(port, 10)
  await port.release()
  const other = rig.open(SerialControlDev.SERIAL4)
  await other.write(pattern(10))
  await readBytes(other, 10)
  await other.release()
  rig.close()
  expect(rig.sim.serial.baudrate(SerialControlDev.SERIAL3)).toBe(57600)
  expect(rig.sim.serial.baudrate(SerialControlDev.SERIAL4)).toBe(0)
  expect(rig.sim.serial.baudChanges).toBe(1)
})

it('keeps two devices apart', async () => {
  const rig = new Rig()
  const shell = rig.open(SerialControlDev.DEV_SHELL)
  const port = rig.open(SerialControlDev.SERIAL2)
  await port.write(utf8('PORT'))
  await shell.write(utf8('echo SHELL\n'))
  const fromShell = await readText(shell, SIM_SHELL_PROMPT)
  const fromPort = await readText(port, 'PORT')
  await shell.release()
  await port.release()
  rig.close()
  expect(fromShell).toBe(`echo SHELL\nSHELL\r\n${SIM_SHELL_PROMPT}`)
  expect(fromPort).toBe('PORT')
})

it('close releases the port, ends reads, refuses writes, and sends nothing more', async () => {
  const rig = new Rig()
  const port = rig.open(SerialControlDev.SERIAL2)
  await port.write(pattern(5))
  await readBytes(port, 5)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL2)).toBe(true)
  const waiting = port.read()
  port.close()
  expect(await waiting).toBe(null)
  expect(await port.read()).toBe(null)
  await delay(100)
  const { requests } = rig.sim.serial
  await delay(100)
  const code = await failureOf(port.write(pattern(3)))
  // a second release is safe, and sends another
  await port.release()
  rig.close()
  expect(port.isClosed).toBe(true)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL2)).toBe(false)
  expect(rig.sim.serial.releases).toBe(1)
  expect(port.released).toBe(2)
  // nothing but the release after the close: no poll
  expect(rig.sim.serial.requests).toBe(requests + 1)
  expect(rig.sim.serial.flags.at(-1)).toBe(0)
  expect(code).toBe('SERIAL_CLOSED')
})

it('releases after a write failed', async () => {
  const rig = new Rig()
  const port = rig.open(SerialControlDev.SERIAL2, 0, 10_000)
  await delay(20)
  rig.link.failWrites = 1
  const failed = await failureOf(port.write(pattern(80)))
  // the link is back: the release goes out
  await port.release()
  rig.close()
  expect(failed).toBe('the link is down')
  expect(port.failed).toBe(1)
  expect(port.releaseFailed).toBe(false)
  expect(rig.sim.serial.releases).toBe(1)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL2)).toBe(false)
})

it('tries the release again, and says when it never got out', async () => {
  const rig = new Rig()
  const port = rig.open(SerialControlDev.SERIAL2)
  await port.write(pattern(4))
  await readBytes(port, 4)
  // the first try fails, the second gets out
  rig.link.failWrites = 1
  await port.release()
  expect(port.releaseFailed).toBe(false)
  expect(port.released).toBe(1)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL2)).toBe(false)

  const other = rig.open(SerialControlDev.SERIAL3)
  await other.write(pattern(4))
  await readBytes(other, 4)
  rig.link.failWrites = -1
  await other.release()
  expect(other.releaseFailed).toBe(true)
  expect(other.failed).toBe(SERIAL_RELEASE_TRIES)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL3)).toBe(true)
  // a later release tries again
  rig.link.failWrites = 0
  await other.release()
  rig.close()
  expect(other.releaseFailed).toBe(false)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL3)).toBe(false)
})

it('sends the release after a write that is under way', async () => {
  const rig = new Rig()
  const port = rig.open(SerialControlDev.SERIAL2, 0, 10_000)
  const writing = failureOf(port.write(pattern(700)))
  port.close()
  const code = await writing
  await port.release()
  await delay(50)
  rig.close()
  expect(code).toBe('SERIAL_CLOSED')
  // whatever chunks went out before the close, the release is the last message, and the port is free
  expect(rig.sim.serial.flags.at(-1)).toBe(0)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL2)).toBe(false)
  expect(rig.sim.serial.releases).toBe(1)
})

it('releases when the connection shuts down', async () => {
  const rig = new Rig()
  const port = rig.open(SerialControlDev.SERIAL2)
  await port.write(pattern(4))
  await readBytes(port, 4)
  await rig.gcs.shutdown()
  await delay(20)
  rig.sim.stop()
  expect(port.isClosed).toBe(true)
  expect(port.released).toBe(1)
  expect(rig.sim.serial.releases).toBe(1)
  expect(rig.sim.serial.exclusive(SerialControlDev.SERIAL2)).toBe(false)
})

it('takes no reply of another vehicle', async () => {
  const rig = new Rig()
  // system 2 is not there: the vehicle (system 1) answers nothing it is not sent, and the stream takes nothing of system 1
  const port = new SerialControlStream(rig.gcs, { system: 2, component: 1 }, { device: SerialControlDev.SERIAL2, pollMs: 20 })
  const mine = rig.open(SerialControlDev.SERIAL2)
  await mine.write(pattern(30))
  const got = await readBytes(mine, 30)
  const none = await readBytes(port, 1, 150)
  await port.release()
  await mine.release()
  rig.close()
  expect(got.length).toBe(30)
  expect(none.length).toBe(0)
  expect(port.replies).toBe(0)
})
