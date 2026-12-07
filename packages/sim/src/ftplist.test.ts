// The directory listing of the FTP client (ListDirectory): the entries of a listing, and the client against the
// simulated vehicle's file system, in pages, with a lossy link, and against a vehicle that answers badly.
import { MavLinkConnection, MemoryStream, fromHex } from '@flight-deck/mavlink'
import {
  FTP_MAX_ENTRIES, FtpClient, FtpError, hexOf, parseListing, type FtpOptions, type Target,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot } from './simulator'

const VEHICLE: Target = { system: 1, component: 1 }
const FAST: FtpOptions = { timeoutMs: 150, retries: 2, session: 7 }

/** A ground station and a simulated vehicle, both running. */
interface Rig {
  /** The ground station's connection. */
  gcs: MavLinkConnection
  /** The vehicle. */
  sim: SimulatedAutopilot
}

/**
 * A ground station and a vehicle on the two ends of a pipe, both running.
 *
 * @returns the two
 */
function rig(): Rig {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  const sim = new SimulatedAutopilot(simEnd)
  void gcs.run()
  void sim.conn.run()

  return { gcs, sim }
}

/**
 * The bytes of a listing written as the vehicle writes it: each entry ends with a NUL byte.
 *
 * @param entries the entries
 * @returns the bytes
 */
function listing(entries: string[]): Uint8Array {
  const bytes: number[] = []
  for (const entry of entries) {
    bytes.push(...new TextEncoder().encode(entry), 0)
  }

  return Uint8Array.from(bytes)
}

/**
 * A file of `size` bytes, to list (what is in it does not matter).
 *
 * @param size its size
 * @returns the file
 */
function file(size: number): Uint8Array {
  return new Uint8Array(size)
}

/**
 * A vehicle with logs in "/APM/LOGS", a file in "/APM" and an empty "/APM/EMPTY".
 *
 * @returns the rig
 */
function withLogs(): Rig {
  const r = rig()
  r.sim.fsFiles.set('/APM/LOGS/00000001.BIN', file(1200))
  r.sim.fsFiles.set('/APM/LOGS/00000002.BIN', file(48))
  r.sim.fsFiles.set('/APM/LOGS/LASTLOG.TXT', file(2))
  r.sim.fsFiles.set('/APM/notes.txt', file(5))
  r.sim.fsDirs.push('/APM/EMPTY')

  return r
}

/**
 * The entry at `i`; the test fails when there is none.
 *
 * @param entries the entries
 * @param i the index
 * @returns the entry
 */
function nth<T>(entries: T[], i: number): T {
  const entry = entries[i]
  if (entry === undefined) {
    throw new Error(`no entry ${i}`)
  }

  return entry
}

/**
 * The FtpError that `work` fails with; the test fails when it does not fail, or fails otherwise.
 *
 * @param work what should fail
 * @returns the error
 */
async function failure(work: () => unknown): Promise<FtpError> {
  try {
    await work()
  } catch (error) {
    if (error instanceof FtpError) {
      return error
    }
    throw error
  }
  throw new Error('it did not fail')
}

/**
 * Checks that every listing is refused as a protocol error.
 *
 * @param bad the listings
 * @param withTime whether they are read as listings with time
 */
async function refusesAll(bad: Uint8Array[], withTime = false): Promise<void> {
  for (const bytes of bad) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    expect((await failure(() => parseListing(bytes, withTime))).code).toBe('FTP_PROTOCOL')
  }
}

/**
 * The listing, followed by `n` zero bytes (an older server fills the packet).
 *
 * @param entries the entries
 * @param n how many zero bytes
 * @returns the bytes
 */
function padded(entries: string[], n: number): Uint8Array {
  const base = listing(entries)
  const out = new Uint8Array(base.length + n)
  out.set(base, 0)

  return out
}

/**
 * The opcodes of the listing requests the vehicle got (ListDirectoryWithTime 16 and ListDirectory 3).
 *
 * @param sim the vehicle
 * @returns them, as "16,3,…"
 */
function listOpcodes(sim: SimulatedAutopilot): string {
  return sim.ftpLog.filter(line => line.startsWith('16 ') || line.startsWith('3 ')).map(line => line.split(' ')[0]).join(',')
}

/**
 * The last request the vehicle got.
 *
 * @param sim the vehicle
 * @returns it, as the simulator logs it
 */
function lastRequest(sim: SimulatedAutopilot): string {
  return sim.ftpLog[sim.ftpLog.length - 1] ?? ''
}

it('parses files (name and size) and directories', () => {
  const l = parseListing(listing(['Fa.BIN\t1200', 'Dsub', 'Fb.BIN\t0']))
  expect(l.count).toBe(3)
  expect(l.entries.map(e => `${e.name}:${e.directory}:${e.size}`).join(',')).toBe('a.BIN:false:1200,sub:true:0,b.BIN:false:0')
  expect(nth(l.entries, 0).time).toBeNull()
})

it('parses a time in a listing with time (0 is none), also for a directory', () => {
  const l = parseListing(listing(['Fa.BIN\t1200\t1783000000', 'Fb.BIN\t5\t0', 'Dsub\t0\t1783000001', 'S']), true)
  expect(l.count).toBe(4)
  expect(l.entries.length).toBe(3)
  expect(nth(l.entries, 0).time).toBe(1783000000)
  // A time of 0 is no time (the vehicle has none), not 1970.
  expect(nth(l.entries, 1).time).toBeNull()
  expect(nth(l.entries, 2).directory).toBe(true)
  expect(nth(l.entries, 2).time).toBe(1783000001)
})

it('refuses a third field in a plain listing: a name with a tab in it is not a size and a time', async () => {
  // In a plain listing a name with a tab in it arrives as it is: `a<TAB>5` of 100 bytes is `Fa\t5\t100`. It must not be
  // read as the file `a` of 5 bytes made at time 100.
  await refusesAll([listing(['Fa\t5\t100']), listing(['Dsub\t0\t5'])], false)
})

it('refuses an entry without a time, or with too many fields, in a listing with time', async () => {
  await refusesAll([['Fa\t5'], ['Dsub'], ['Fa\t5\tsoon'], ['Fa\t5\t1\t2']].map(listing), true)
})

it('refuses names that are not UTF-8, so that none is taken for another', async () => {
  // Two different names that a decoder turns into the same text would be taken for one name twice.
  const bad: number[][] = [
    [0x46, 0xFF, 0x09, 0x31, 0],
    [0x46, 0xC3, 0x09, 0x31, 0],
    [0x46, 0xC0, 0x80, 0x09, 0x31, 0],
    [0x46, 0xED, 0xA0, 0x80, 0x09, 0x31, 0],
    [0x46, 0xF4, 0x90, 0x80, 0x80, 0x09, 0x31, 0],
  ]
  await refusesAll(bad.map(bytes => Uint8Array.from(bytes)))
})

it('accepts names in UTF-8', () => {
  const l = parseListing(listing(['Fżółć.BIN\t5', 'Fdata_日本.BIN\t7', 'Fsmile_😀\t1']))
  expect(l.entries.map(e => e.name).join(',')).toBe('żółć.BIN,data_日本.BIN,smile_😀')
})

it('counts a skip entry and does not return it', () => {
  const l = parseListing(listing(['S', 'Fa\t1']))
  expect(l.count).toBe(2)
  expect(l.entries.length).toBe(1)
})

it('ignores zero padding after the last entry, and does not count it', () => {
  const one = parseListing(padded(['Fa\t1', 'Dsub'], 1))
  expect(one.entries.map(e => e.name).join(',')).toBe('a,sub')
  expect(one.count).toBe(2)
  // A whole packet of it: 239 bytes.
  const full = parseListing(padded(['Fa\t1', 'Dsub'], 239 - listing(['Fa\t1', 'Dsub']).length))
  expect(full.entries.length).toBe(2)
  expect(full.count).toBe(2)
  const withTime = parseListing(padded(['Fa\t1\t0'], 100), true)
  expect(withTime.entries.length).toBe(1)
})

it('skips empty entries wherever they are, without counting them', () => {
  // Between entries, at the start, and a page of nothing else: none is an entry, none is counted.
  const between = parseListing(listing(['Fa\t1', '', 'Fb\t2']))
  expect(between.entries.map(e => e.name).join(',')).toBe('a,b')
  expect(between.count).toBe(2)
  const body = listing(['Fa\t1'])
  const lead = new Uint8Array(1 + body.length)
  lead.set(body, 1)
  expect(parseListing(lead).count).toBe(1)
  expect(parseListing(padded([], 3)).count).toBe(0)
})

// Captured from Copter-4.7.2 (ArduPilot SITL, the CI build, fb773567896014da007bca58358704d4a0d8516f) as the hex dump
// of a failing parse: ListDirectory of "/logs" after a flight, one page of 48 bytes. Every entry is followed by a second
// NUL byte, and the "." and ".." entries come first; the files have a size and no time.
//   44 2e 00 00 44 2e 2e 00 00 46 4c 41 53 54 4c 4f 47 2e 54 58 54 09 33 00 00
//   46 30 30 30 30 30 30 30 31 2e 42 49 4e 09 36 33 38 31 35 36 38 00 00
it('reads the bytes Copter-4.7.2 sends (captured)', () => {
  const bytes = fromHex(`
    44 2e 00 00 44 2e 2e 00 00 46 4c 41 53 54 4c 4f 47 2e 54 58 54 09 33 00 00
    46 30 30 30 30 30 30 30 31 2e 42 49 4e 09 36 33 38 31 35 36 38 00 00`)
  const page = parseListing(bytes)
  expect(page.entries.map(e => e.name).join(',')).toBe('LASTLOG.TXT,00000001.BIN')
  expect(page.count).toBe(4)
  expect(nth(page.entries, 1).size).toBe(6381568)
})

it('lists from a server that pads every reply to a full packet', async () => {
  const r = rig()
  for (let i = 0; i < 70; i++) {
    r.sim.fsFiles.set(`/APM/LOGS/${30000000 + i}.BIN`, file(10 + i))
  }
  r.sim.ftpMode = 'padlist'
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS')
  r.gcs.close()
  // The padding is not counted: every page continues where the last one's entries ended.
  expect(entries.length).toBe(70)
  expect(nth(entries, 0).name).toBe('30000000.BIN')
  expect(nth(entries, 69).name).toBe('30000069.BIN')
})

it('carries the bytes of a page that cannot be read in the error', async () => {
  const page = Uint8Array.from([0, 0x46, 0x61, 0])
  const e = await failure(() => parseListing(page))
  expect(e.code).toBe('FTP_PROTOCOL')
  expect(e.message.includes('[the page, 4 bytes: 00 46 61 00]')).toBe(true)
  expect(hexOf(new Uint8Array(0))).toBe('0 bytes: ')
  // At most 64 bytes are shown, and the length of the whole.
  expect(hexOf(new Uint8Array(100)).startsWith('100 bytes: 00 00')).toBe(true)
  expect(hexOf(new Uint8Array(100)).endsWith(' ...')).toBe(true)
})

it('leaves out "." and "..", and counts them', () => {
  // A real vehicle (ArduPilot SITL) lists them: they count for the offset and are not returned.
  const l = parseListing(listing(['D.', 'D..', 'Feeprom.bin\t16384', 'D@ROMFS']))
  expect(l.count).toBe(4)
  expect(l.entries.map(e => e.name).join(',')).toBe('eeprom.bin,@ROMFS')
})

it('refuses entries that are not entries: a size that is not a number, none, no name, an unknown kind, more fields',
  async () => {
    const bad = [
      ['Fa.BIN\t12x'],
      ['Fa.BIN'],
      ['Fa.BIN\t'],
      ['F\t12'],
      ['D'],
      ['Xwhat'],
      ['Fa\t1\t2\t3'],
      ['Fa\t1\tsoon'],
      ['Fa\t99999999999'],
    ]
    await refusesAll(bad.map(listing))
  })

it('refuses an entry that is cut off (no NUL)', async () => {
  const whole = listing(['Fa.BIN\t12'])
  await refusesAll([whole.slice(0, whole.length - 1)])
})

it('lists the logs of a directory: names and sizes, no time unless the vehicle gives one', async () => {
  const r = withLogs()
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS')
  r.gcs.close()
  expect(entries.map(e => `${e.name}:${e.size}`).join(',')).toBe('00000001.BIN:1200,00000002.BIN:48,LASTLOG.TXT:2')
  expect(nth(entries, 0).directory).toBe(false)
  // The vehicle gave no time, so there is none: it is not made up.
  expect(nth(entries, 0).time).toBeNull()
  // A listing begins with a reset of the sessions; then ListDirectoryWithTime (16) is asked. The listing is ended with a
  // terminate of session 0.
  expect(nth(r.sim.ftpLog, 0).startsWith('2 ')).toBe(true)
  expect(nth(r.sim.ftpLog, 1).startsWith('16 s0 o0')).toBe(true)
  expect(lastRequest(r.sim).startsWith('1 s0')).toBe(true)
})

it('lists directories and files, the root, and a path with a slash at its end', async () => {
  const r = withLogs()
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  const apm = await client.listDirectory('/APM')
  const root = await client.listDirectory('/')
  const slash = await client.listDirectory('/APM/LOGS/')
  r.gcs.close()
  expect(apm.map(e => `${e.name}:${e.directory}`).join(',')).toBe('notes.txt:false,LOGS:true,EMPTY:true')
  expect(root.map(e => `${e.name}:${e.directory}`).join(',')).toBe('APM:true')
  expect(slash.length).toBe(3)
})

it('gives the time of a file when the vehicle does', async () => {
  const r = withLogs()
  r.sim.fsTimes.set('/APM/LOGS/00000001.BIN', 1783000000)
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS')
  r.gcs.close()
  expect(nth(entries, 0).time).toBe(1783000000)
  expect(nth(entries, 1).time).toBeNull()
})

it('falls back to the plain listing for firmware without ListDirectoryWithTime, and remembers it', async () => {
  const r = withLogs()
  r.sim.fsTimes.set('/APM/LOGS/00000001.BIN', 1783000000)
  r.sim.ftpMode = 'oldlist'
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  const first = await client.listDirectory('/APM/LOGS')
  const second = await client.listDirectory('/APM/LOGS')
  r.gcs.close()
  // The old firmware gives no time, and the client does not make one up.
  expect(first.map(e => `${e.name}:${e.size}`).join(',')).toBe('00000001.BIN:1200,00000002.BIN:48,LASTLOG.TXT:2')
  expect(nth(first, 0).time).toBeNull()
  expect(second.length).toBe(3)
  // 16 once (refused), then only the plain one: a page and the end of the listing, for each of the two listings.
  expect(listOpcodes(r.sim)).toBe('16,3,3,3,3')
})

it('falls back to the plain listing when the time opcode is answered with Fail (Copter-4.7.2), and remembers it',
  async () => {
    const r = withLogs()
    // Copter-4.7.2 answers an opcode it has no code for with Fail, not UNKNOWN_COMMAND.
    r.sim.ftpMode = 'failwithtime'
    const client = new FtpClient(r.gcs, VEHICLE, FAST)
    const entries = await client.listDirectory('/APM/LOGS')
    const again = await client.listDirectory('/APM/LOGS')
    r.gcs.close()
    expect(entries.map(e => e.name).join(',')).toBe('00000001.BIN,00000002.BIN,LASTLOG.TXT')
    expect(again.length).toBe(3)
    expect(client.listMode).toBe(2)
    // 16 once (Fail), then only the plain one.
    expect(listOpcodes(r.sim)).toBe('16,3,3,3,3')
  })

it('asks a plain listing again once when it is answered with Fail, after a reset of the sessions', async () => {
  const r = withLogs()
  r.sim.ftpMode = 'oldlist'
  r.sim.ftpFailLists = 1
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS')
  r.gcs.close()
  expect(entries.length).toBe(3)
  // The reset before the listing, the listing refused, the reset again, the listing.
  const resets = r.sim.ftpLog.filter(line => line.startsWith('2 ')).length
  expect(resets >= 3).toBe(true)
})

it('fails, naming the opcode, when the plain listing stays refused', async () => {
  const r = withLogs()
  r.sim.ftpMode = 'oldlist'
  r.sim.ftpFailLists = 10
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS'))
  expect(e.code).toBe('FTP_FAILED')
  expect(e.message.includes('with ListDirectory:')).toBe(true)
  r.gcs.close()
  // Asked twice (the second after the reset), not again and again; and the session is ended.
  expect(r.sim.ftpLog.filter(line => line.startsWith('3 ')).length).toBe(2)
  expect(lastRequest(r.sim).startsWith('1 s0')).toBe(true)
})

it('names the opcode used in an error', async () => {
  const r = withLogs()
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/NOPE'))
  expect(e.code).toBe('FTP_ERRNO')
  expect(e.message.includes('with ListDirectoryWithTime')).toBe(true)
  r.gcs.close()
})

it('leaves out a name with a tab in a listing with time (the vehicle writes S)', async () => {
  const r = withLogs()
  r.sim.fsFiles.set('/APM/LOGS/a\t5', file(100))
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS')
  r.gcs.close()
  // The vehicle writes `S` for it: it is left out, and the rest is listed.
  expect(entries.map(e => e.name).join(',')).toBe('00000001.BIN,00000002.BIN,LASTLOG.TXT')
})

it('refuses a name with a tab in a plain listing instead of reading it as a size and a time', async () => {
  const r = withLogs()
  r.sim.fsFiles.set('/APM/LOGS/a\t5', file(100))
  r.sim.ftpMode = 'oldlist'
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS'))
  // Not the file `a` of 5 bytes made at time 100.
  expect(e.code).toBe('FTP_PROTOCOL')
  r.gcs.close()
})

it('ends the listing with a terminate also after a failure', async () => {
  const r = withLogs()
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/NOPE'))
  expect(e.code).toBe('FTP_ERRNO')
  r.gcs.close()
  expect(lastRequest(r.sim).startsWith('1 s0')).toBe(true)
})

it('lists an empty directory as empty', async () => {
  const r = withLogs()
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/EMPTY')
  r.gcs.close()
  expect(entries.length).toBe(0)
})

it('fails as the vehicle says for a directory that is not there', async () => {
  const r = withLogs()
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/NOPE'))
  expect(`${e.code} ${e.errno}`).toBe('FTP_ERRNO 2')
  r.gcs.close()
})

it('takes a long listing in pages, each skipping the entries already read', async () => {
  const r = rig()
  for (let i = 0; i < 70; i++) {
    r.sim.fsFiles.set(`/APM/LOGS/${10000000 + i}.BIN`, file(100 + i))
  }
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS')
  r.gcs.close()
  expect(entries.length).toBe(70)
  expect(nth(entries, 0).name).toBe('10000000.BIN')
  expect(nth(entries, 69).name).toBe('10000069.BIN')
  expect(nth(entries, 69).size).toBe(169)
  // More than one request, each skipping the entries already read.
  const asks = r.sim.ftpLog.filter(line => line.startsWith('16 '))
  expect(asks.length > 2).toBe(true)
  expect(nth(asks, 0).includes('o0')).toBe(true)
  expect(nth(asks, 1).includes('o0')).toBe(false)
})

it('takes pages of one entry', async () => {
  const r = withLogs()
  r.sim.ftpListPage = 1
  const entries = await new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS')
  r.gcs.close()
  expect(entries.length).toBe(3)
  const asks = r.sim.ftpLog.filter(line => line.startsWith('16 '))
  expect(asks.map(line => line.split(' ')[2]).join(',')).toBe('o0,o1,o2,o3')
})

it('lists on a link that loses packets', async () => {
  const r = rig()
  for (let i = 0; i < 40; i++) {
    r.sim.fsFiles.set(`/APM/LOGS/${20000000 + i}.BIN`, file(i))
  }
  r.sim.ftpLoss = 20
  const entries = await new FtpClient(r.gcs, VEHICLE, { timeoutMs: 100, retries: 20, session: 7 }).listDirectory('/APM/LOGS')
  r.gcs.close()
  expect(entries.length).toBe(40)
  expect(nth(entries, 39).name).toBe('20000039.BIN')
})

it('refuses a listing that repeats its first page', async () => {
  const r = withLogs()
  r.sim.ftpListPage = 2
  r.sim.ftpMode = 'relist'
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS'))
  expect(e.code).toBe('FTP_PROTOCOL')
  r.gcs.close()
})

it('refuses an Ack with nothing in it and no end of listing', async () => {
  const r = withLogs()
  r.sim.ftpMode = 'emptylist'
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory('/APM/LOGS'))
  expect(e.code).toBe('FTP_PROTOCOL')
  r.gcs.close()
})

it('refuses a listing of more entries than the most (a vehicle that never ends one cannot fill the memory)', async () => {
  const r = rig()
  for (let i = 0; i < FTP_MAX_ENTRIES + 50; i++) {
    r.sim.fsFiles.set(`/L/${i}`, file(1))
  }
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 2000, retries: 1, session: 7 })
  const e = await failure(() => client.listDirectory('/L'))
  expect(e.code).toBe('FTP_PROTOCOL')
  r.gcs.close()
}, 60_000)

it('refuses a path that does not fit a packet, and sends nothing', async () => {
  const r = withLogs()
  const e = await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).listDirectory(`/${'a'.repeat(300)}`))
  expect(e.code).toBe('FTP_PROTOCOL')
  r.gcs.close()
  expect(r.sim.ftpLog.length).toBe(0)
})

it('times out when nothing answers', async () => {
  const r = withLogs()
  r.sim.ftpMode = 'silent'
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 50, retries: 1, session: 7 })
  const e = await failure(() => client.listDirectory('/APM/LOGS'))
  expect(e.code).toBe('FTP_TIMEOUT')
  r.gcs.close()
})

it('is cancelled with the signal', async () => {
  const r = withLogs()
  const stop = new AbortController()
  stop.abort()
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 100, retries: 1, session: 7, signal: stop.signal })
  const e = await failure(() => client.listDirectory('/APM/LOGS'))
  expect(e.code).toBe('FTP_ABORTED')
  r.gcs.close()
})
