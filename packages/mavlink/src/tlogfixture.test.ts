// The reader on a recording that ANOTHER program wrote, with no SITL and no MAVProxy needed: `fixtures/mavproxy.tlog` is
// the `mav.tlog` that MAVProxy 1.8.75 (pymavlink 2.4.50) wrote for 25 s while connected to the second serial port of an
// ArduCopter SITL (the CI firmware, Copter-4.7.2, `-w --model quad --speedup 1 --defaults copter.parm`). It is the whole
// file as MAVProxy left it (105916 bytes; it was ended with SIGKILL and happened to end at a record boundary), made in a
// temporary directory of the test (it holds no path, host name or user name, which the last test checks), by
// pikoc-mavlink's sitl.test.pi ("another program", `keepIfAsked`). The numbers below are what the reader found in it the
// day it was made; they are exact because the file is.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  Attitude, GpsGlobalOrigin, GpsRawInt, HomePosition, StatusText, TerrainReport, TerrainRequest,
} from './dialects/common'
import { Ahrs2, SimState } from './dialects/ardupilotmega'
import { GlobalPositionInt } from './dialects/standard'
import { Heartbeat, MavAutopilot, MavType } from './dialects/minimal'
import { TlogReader, type TlogRecord } from './tlog'

const FILE = new URL('../fixtures/mavproxy.tlog', import.meta.url)

/** What was read. */
interface Found {
  /** The records. */
  records: TlogRecord[]
  /** The reader. */
  reader: TlogReader
}

/**
 * Takes every record the reader has whole.
 *
 * @param out where to
 */
function drain(out: Found): void {
  for (let r = out.reader.next(); r !== null; r = out.reader.next()) {
    out.records.push(r)
  }
}

/**
 * Reads the file a chunk at a time (a size that is not a multiple of anything), keeping the records.
 *
 * @param chunk the chunk size
 * @returns what was found
 */
function readFixture(chunk: number): Found {
  const bytes = new Uint8Array(readFileSync(FILE))
  const out: Found = { records: [], reader: new TlogReader() }
  for (let at = 0; at < bytes.length; at += chunk) {
    out.reader.push(bytes.slice(at, Math.min(at + chunk, bytes.length)))
    drain(out)
  }
  out.reader.finish()
  drain(out)

  return out
}

/**
 * Checks the report's counts.
 *
 * @param got what was read
 */
function checkCounts(got: Found): void {
  const p = got.reader.report
  expect(p.records).toBe(2480)
  expect(got.records.length).toBe(2480)
  expect([p.v2, p.v1, p.signed, p.crcFailures, p.unknown, p.bytesSkipped, p.bytesCut]).toEqual([2480, 0, 0, 0, 0, 0, 0])
  expect(p.cutEnd).toBe(false)
  expect(p.segments).toBe(1)
  expect(p.jumps).toBe(0)
  expect(p.dated).toBe(true)
  expect(p.bytesFed).toBe(105_916)
  expect(p.bytesInRecords).toBe(105_916)
  expect(p.byId.size).toBe(33)
}

/**
 * Checks the message ids, the duration and the order.
 *
 * @param got what was read
 */
function checkMessages(got: Found): void {
  const p = got.reader.report
  // The exact set of message ids with their counts: a regenerated fixture changes this line, and what changed is to be
  // reviewed.
  const ids = [...p.byId.keys()].sort((a, b) => a - b)
  expect(ids.map(id => `${id}x${p.byId.get(id)}`).join(' ')).toBe(
    '0x53 1x95 2x94 22x25 24x94 27x95 29x95 30x95 33x95 36x95 42x95 49x1 62x95 65x95 66x2 74x95 111x2 116x95 125x95 129x95 '
    + '133x38 136x94 137x95 147x94 152x95 163x95 164x94 178x87 193x90 241x94 242x1 253x17 11030x80',
  )
  // The messages the Flights view draws from, and the vehicle's and MAVProxy's heartbeats.
  expect([0, 30, 33, 1, 24, 241, 253].map(id => p.byId.get(id))).toEqual([53, 95, 95, 95, 94, 94, 17])
  // Twenty-five seconds, in the order of the file.
  const seconds = (p.lastUs - p.firstUs) / 1_000_000
  expect(seconds > 20 && seconds < 30).toBe(true)
  const ordered = got.records.every((r, i) => i === 0 || r.timeUs + 1_000_000 >= got.records[i - 1]!.timeUs)
  expect(ordered).toBe(true)
}

it('reads it whole: every record, no damage, one segment, dated, at any chunk size', () => {
  for (const chunk of [65_536, 4099]) {
    const got = readFixture(chunk)
    checkCounts(got)
    checkMessages(got)
  }
})

it('decodes what the vehicle sent: its heartbeat and its attitude', () => {
  const got = readFixture(65_536)
  const beatRecord = got.records.find(r => r.msgid === 0 && r.sysid === 1)
  const attitudeRecord = got.records.find(r => r.msgid === 30)

  expect(beatRecord).toBeDefined()
  const beat = Heartbeat.decode(beatRecord!.payload())
  expect(beat.type).toBe(MavType.QUADROTOR)
  expect(beat.autopilot).toBe(MavAutopilot.ARDUPILOTMEGA)
  expect(attitudeRecord).toBeDefined()
  const attitude = Attitude.decode(attitudeRecord!.payload())
  // A vehicle standing still on the ground: angles in radians, within a half turn (a pitch within a quarter).
  expect(attitude.roll > -3.2 && attitude.roll < 3.2).toBe(true)
  expect(attitude.pitch > -1.6 && attitude.pitch < 1.6).toBe(true)
  expect(attitude.yaw > -3.2 && attitude.yaw < 6.4).toBe(true)
  // MAVProxy's own heartbeat (system 255) is in the recording too: a recording holds every sender.
  const others = got.records.filter(r => r.msgid === 0 && r.sysid !== 1).length
  expect(others > 0).toBe(true)
})

/**
 * The texts the vehicle sent (STATUSTEXT, 17 of them): its start-up lines, all of them. A text outside this list fails
 * the test, so that nothing identifying (a path, a host name, a user name: SITL prints its working directory in some
 * versions) can be in the fixture.
 */
const TEXTS = [
  'Barometer 1 calibration complete',
  'Barometer 2 calibration complete',
  'ArduPilot Ready',
  'AHRS: DCM active',
  'RC7: SaveWaypoint LOW',
  'EKF3 IMU0 initialised',
  'EKF3 IMU1 initialised',
  'AHRS: EKF3 active',
  'EKF3 IMU0 tilt alignment complete',
  'EKF3 IMU1 tilt alignment complete',
  'EKF3 IMU0 MAG0 initial yaw alignment complete',
  'EKF3 IMU1 MAG0 initial yaw alignment complete',
  'GPS 1: probing for u-blox at 230400 baud',
  'GPS 1: detected u-blox',
  'EKF3 IMU0 origin set',
  'Field Elevation Set: 584m',
  'EKF3 IMU1 origin set',
]

/**
 * Whether a position (degrees) is "no position" (0, 0: the receiver has no fix yet) or within a degree of SITL's default
 * home (-35.36, 149.16, near Canberra): a position anywhere else would be where somebody really was.
 *
 * @param lat the latitude
 * @param lon the longitude
 * @returns true when it is
 */
function isSitlHomeOrNone(lat: number, lon: number): boolean {
  const none = lat === 0 && lon === 0

  return none || (Math.abs(lat + 35.36) < 1 && Math.abs(lon - 149.16) < 1)
}

/** A message class with a position: how to decode it, and its latitude and longitude fields. */
type Positioned = [{ decode(p: Uint8Array): object }, string, string]

/**
 * The position (degrees E7: latitude, longitude) of each message of the fixture that has a position field (checked
 * against the dialects' fields of all 33 kinds): GPS_RAW_INT 24, GLOBAL_POSITION_INT 33, GPS_GLOBAL_ORIGIN 49,
 * TERRAIN_REQUEST 133, TERRAIN_REPORT 136, SIMSTATE 164, AHRS2 178, HOME_POSITION 242.
 */
const POSITIONS = new Map<number, Positioned>([
  [24, [GpsRawInt, 'lat', 'lon']],
  [33, [GlobalPositionInt, 'lat', 'lon']],
  [49, [GpsGlobalOrigin, 'latitude', 'longitude']],
  [133, [TerrainRequest, 'lat', 'lon']],
  [136, [TerrainReport, 'lat', 'lon']],
  [164, [SimState, 'lat', 'lng']],
  [178, [Ahrs2, 'lat', 'lng']],
  [242, [HomePosition, 'latitude', 'longitude']],
])

/**
 * The position a record carries, or an empty list for a message that carries none.
 *
 * @param r the record
 * @returns latitude and longitude (degrees E7), or nothing
 */
function positionOf(r: TlogRecord): number[] {
  const kind = POSITIONS.get(r.msgid)
  if (kind === undefined) {
    return []
  }
  const m = kind[0].decode(r.payload()) as Record<string, number>

  return [m[kind[1]]!, m[kind[2]]!]
}

/**
 * Whether a record is a STATUSTEXT with a text that is not in the list.
 *
 * @param r the record
 * @returns the text, or null
 */
function unexpectedText(r: TlogRecord): string | null {
  const text = r.msgid === 253 ? StatusText.decode(r.payload()).text : null

  return text === null || TEXTS.includes(text) ? null : `text: ${text}`
}

/**
 * What in a record could identify somebody: a text not in the list, or a position away from SITL's home.
 *
 * @param r the record
 * @returns what is unexpected, or null
 */
function unexpectedIn(r: TlogRecord): string | null {
  const at = positionOf(r)
  if (at.length === 2 && !isSitlHomeOrNone(at[0]! / 1e7, at[1]! / 1e7)) {
    return `message ${r.msgid} at ${at[0]}, ${at[1]}`
  }

  return unexpectedText(r)
}

it('holds no text and no position that could identify anybody: only the start-up lines and SITL\'s default home', () => {
  const got = readFixture(65_536)
  const unexpected = got.records.map(r => unexpectedIn(r)).filter(u => u !== null)
  const texts = got.records.filter(r => r.msgid === 253).length
  const positions = got.records.filter(r => positionOf(r).length === 2).length

  expect(unexpected).toEqual([])
  expect(texts).toBe(17)
  // 24 x94, 33 x95, 49 x1, 133 x38, 136 x94, 164 x94, 178 x87, 242 x1.
  expect(positions).toBe(94 + 95 + 1 + 38 + 94 + 94 + 87 + 1)
})
