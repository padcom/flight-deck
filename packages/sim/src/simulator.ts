// A simulated autopilot: a vehicle on the far end of a byte stream, for trying an application (or testing it) without
// hardware or SITL. It's ArduPilot Copter-like: system 1, component 1, C-cast parameters, HEARTBEAT, SYS_STATUS and
// ATTITUDE once a second (or as fast as asked), and it answers PARAM_REQUEST_LIST, PARAM_REQUEST_READ and PARAM_SET. Its
// data is deterministic, except the time since boot in ATTITUDE, which is real time.
//
// SYS_STATUS and ATTITUDE come at each tick unless MAV_CMD_SET_MESSAGE_INTERVAL (or REQUEST_DATA_STREAM for their
// streams, EXTENDED_STATUS and EXTRA1) gave them a rate of their own, which it then keeps until it reboots (`reboot()`
// forgets every rate, restarts the clock and can go quiet for a while).
import {
  Attitude, AttitudeTarget, AutopilotVersion, CommandAck, CommandLong, Crc32, FileTransferProtocol, GlobalPositionInt,
  GpsFixType, GpsRawInt, Heartbeat, HomePosition, MavAutopilot, MavCmd, MavDataStream, MavLinkConnection, MavLinkProtocolV2,
  MavModeFlag, MavParamType, MavProtocolCapability, MavResult, MavState, MavType, ParamRequestList, ParamRequestRead,
  ParamSet, ParamValue, RcChannels, RequestDataStream, ServoOutputRaw, SysStatus, SystemTime, TimeSync, VfrHud, delay,
  type ByteStream, type MavLinkData, type Received,
} from '@flight-deck/mavlink'
import {
  FTP_MAX_DATA, FtpError, FtpNack, FtpOpcode, FtpPacket, ParamEncoding, ParamPackError, TypedParamValue, decodeParam,
  encodeParam, encodeParamPack, ftpMessage, ftpPacketOf, showParam,
  type PackedParam, type Target,
} from '@flight-deck/vehicle'
import { SimCalibration } from './simcal'
import { SimCompass } from './simcompass'
import { SimControl } from './simcontrol'
import { SimLogs } from './simlogs'
import { SimMissions } from './simmission'
import { SimMotors } from './simmotor'
import { actualRate, desiredRate } from './simrate'
import { SimRc } from './simrc'
import { SimSerial } from './simserial'
import { SimSigning } from './simsigning'

/** The most packets one burst sends. */
const BURST_PACKETS = 2000

/** How long an FTP session must have been idle before another open may take it over (ms). */
const FTP_IDLE_MS = 3000

/** How many FTP sessions the vehicle has. */
const FTP_SESSIONS = 5

/** The errno of a file that is not there. */
const ENOENT = 2

/** The errno of an I/O error. */
const EIO = 5

/** The errno of an invalid argument. */
const EINVAL = 22

/**
 * Sends a message, ignoring a failure (a link that's gone is noticed elsewhere).
 *
 * @param conn the connection
 * @param m the message
 */
async function sendQuietly(conn: MavLinkConnection, m: MavLinkData): Promise<void> {
  try {
    await conn.send(m)
  } catch {
    // the link is gone
  }
}

/** An FTP request and who sent it. */
class FtpAsk {
  /**
   * A request.
   *
   * @param req the request
   * @param to who sent it
   */
  constructor(readonly req: FtpPacket, readonly to: Target) {}
}

/**
 * The last reply sent to one sender on one session, and the sequence number of the request it answered. A repeated
 * request (the same sender, session and sequence number: the reply was lost) is answered with this packet again, without
 * being handled again, as the vehicle does.
 */
class FtpCached {
  /**
   * A reply kept.
   *
   * @param seq the sequence number of the request it answered
   * @param message the reply
   */
  constructor(readonly seq: number, readonly message: FileTransferProtocol) {}
}

/** One open FTP session of the simulated vehicle: the file as it was made when it was opened. */
class FtpSession {
  /**
   * The size every read of this file must ask for: fixed by the first read (the packed parameter file computes its
   * padding from it, and answers EINVAL to any other). 0 until the first read.
   */
  readSize = 0
  /** When it was last used (ms since 1970). */
  lastAt = Date.now()

  /**
   * A session.
   *
   * @param id its number
   * @param file the file it has open
   */
  constructor(readonly id: number, readonly file: Uint8Array) {}
}

/** How an FTP reply goes. */
interface FtpReplyOptions {
  /** Its sequence number. */
  seq: number
  /** The offset it says. */
  offset?: number
  /** Whether it ends a burst. */
  burstComplete?: boolean
  /** Whether it is kept to answer a repeat of the request with (default true). */
  remember?: boolean
}

/** Where a burst is. */
interface BurstState {
  /** The offset of the next chunk. */
  offset: number
  /** The sequence number of the next packet. */
  seq: number
  /** How many packets it sent. */
  sent: number
}

/** What the query of "@PARAM/param.pck" asks for. */
interface ParamQuery {
  /** The first parameter. */
  start: number
  /** How many. */
  count: number
  /** Whether with the firmware defaults. */
  withDefaults: boolean
}

/**
 * The `n` bytes of `file` from `at` (fewer at its end).
 *
 * @param file the file
 * @param at the offset
 * @param n how many bytes
 * @returns the bytes
 */
function slice(file: Uint8Array, at: number, n: number): Uint8Array {
  return file.slice(at, Math.max(at, Math.min(at + n, file.length)))
}

/**
 * How many parameters a packed parameter file says it holds (its header's `num_params`).
 *
 * @param file the file
 * @returns the count
 */
function readCount(file: Uint8Array): number {
  return file.length < 4 ? 0 : file[2]! | (file[3]! << 8)
}

/**
 * The number in `text` (digits only; 0 for anything else).
 *
 * @param text the text
 * @returns the number
 */
function parseNumber(text: string): number {
  return /^\d*$/u.test(text) ? Number(text) : 0
}

/**
 * The query of "@PARAM/param.pck" (`start=N&count=C&withdefaults=1`, all optional).
 *
 * @param query the query
 * @param count how many parameters the vehicle has
 * @returns what it asks for
 */
function parseQuery(query: string, count: number): ParamQuery {
  const q: ParamQuery = { start: 0, count, withDefaults: false }
  const setters = new Map<string, (v: string) => void>([
    ['start', v => { q.start = parseNumber(v) }],
    ['count', v => { q.count = parseNumber(v) }],
    ['withdefaults', v => { q.withDefaults = v === '1' }],
  ])
  for (const pair of query.split('&')) {
    const kv = pair.split('=')
    if (kv.length === 2) {
      setters.get(kv[0]!)?.(kv[1]!)
    }
  }

  return q
}

/**
 * `n` as 4 little-endian bytes.
 *
 * @param n the number
 * @returns the bytes
 */
function le32(n: number): Uint8Array {
  return Uint8Array.from([0, 1, 2, 3], i => Math.floor(n / 2 ** (8 * i)) & 0xFF)
}

/**
 * The text of an FTP request's data.
 *
 * @param data the data
 * @returns the text
 */
function textOf(data: Uint8Array): string {
  return new TextDecoder().decode(data)
}

/**
 * The directory `path` without a trailing slash ("/" for the root).
 *
 * @param path the path
 * @returns the directory
 */
function fsClean(path: string): string {
  const p = path.replace(/(?<=.)\/+$/u, '')

  return p.length === 0 ? '/' : p
}

/**
 * The directory a path is in ("/" for one in the root).
 *
 * @param path the path
 * @returns its directory
 */
function fsParent(path: string): string {
  const up = path.split('/').slice(0, -1).join('/')

  return up.length === 0 ? '/' : up
}

/**
 * The name of `path` in its directory `dir`.
 *
 * @param path the path
 * @param dir its directory
 * @returns the name
 */
function fsName(path: string, dir: string): string {
  return path.slice(dir === '/' ? 1 : dir.length + 1)
}

/**
 * One entry as ListDirectory writes it.
 *
 * @param kind "F" or "D"
 * @param name its name
 * @param size its size (0 for a directory)
 * @returns what a listing says
 */
function fsEntryPlain(kind: string, name: string, size: number): string {
  return kind === 'D' ? `D${name}` : `F${name}\t${size}`
}

/**
 * One entry as ListDirectory (`withTime` false) or ListDirectoryWithTime writes it.
 *
 * @param entry the entry: kind ("F" or "D"), name, size (0 for a directory) and time (0 for none)
 * @param entry.kind the kind
 * @param entry.name the name
 * @param entry.size the size
 * @param entry.mtime the time
 * @param withTime whether ListDirectoryWithTime
 * @returns what a listing says
 */
function fsEntry(entry: { kind: string, name: string, size: number, mtime: number }, withTime: boolean): string {
  const { kind, name, size, mtime } = entry
  if (!withTime) {
    return fsEntryPlain(kind, name, size)
  }

  return name.includes('\t') ? 'S' : `${kind}${name}\t${size}\t${mtime}`
}

/** One parameter of the simulated vehicle. */
export interface SimParam {
  /** Its name. */
  id: string
  /** Its value. */
  value: TypedParamValue
  /** The firmware's default, when it differs from the value (served in the packed parameter file when asked for defaults). */
  firmwareDefault?: TypedParamValue
}

/**
 * A parameter written to `value`. Its firmware default stays what it was: the value it started with when it had none of
 * its own. It is kept only while it differs from the value, as the packed parameter file carries a default only then.
 *
 * @param p the parameter
 * @param value its new value
 * @returns the parameter written
 */
function written(p: SimParam, value: TypedParamValue): SimParam {
  const firmware = p.firmwareDefault ?? p.value
  if (showParam(firmware) === showParam(value)) {
    return { id: p.id, value }
  }

  return { id: p.id, value, firmwareDefault: firmware }
}

/**
 * A Copter's parameters of the Flight Modes page (the six modes of the switch on channel 5, Simple and Super Simple off) and of
 * the Frame Type page (a quad in X), after the others so that the indexes the tests rely on hold.
 *
 * @returns the parameters
 */
function modeAndFrameParams(): SimParam[] {
  const i8 = (id: string, value: number): SimParam => ({ id, value: TypedParamValue.int(value, MavParamType.INT8) })

  return [
    ...[0, 2, 5, 6, 16, 3].map((mode, i) => i8(`FLTMODE${i + 1}`, mode)),
    i8('FLTMODE_CH', 5),
    i8('SIMPLE', 0),
    i8('SUPER_SIMPLE', 0),
    i8('FRAME_CLASS', 1),
    i8('FRAME_TYPE', 1),
  ]
}

/**
 * ArduPilot Copter-like parameters: the Drone Configurator's fixtures' twelve first, in the order the tests rely on, then more
 * of a Copter's, for the Setup pages (the fence, the failsafes, the battery monitor, the roll rate, the flight modes, the frame).
 *
 * @returns the parameters
 */
export function defaultSimParams(): SimParam[] {
  const i32 = MavParamType.INT32
  const r32 = MavParamType.REAL32

  return [
    { id: 'ARMING_CHECK', value: TypedParamValue.int(1, i32) },
    { id: 'BATT_CAPACITY', value: TypedParamValue.int(5200, i32) },
    { id: 'BATT_LOW_VOLT', value: TypedParamValue.real(10.5, r32) },
    { id: 'FENCE_ENABLE', value: TypedParamValue.int(0, MavParamType.INT8) },
    { id: 'FENCE_RADIUS', value: TypedParamValue.real(150.0, r32) },
    { id: 'FS_THR_ENABLE', value: TypedParamValue.int(1, MavParamType.INT8) },
    { id: 'LOIT_SPEED', value: TypedParamValue.real(1250.0, r32) },
    { id: 'PILOT_SPEED_UP', value: TypedParamValue.int(250, MavParamType.INT16) },
    { id: 'RTL_ALT', value: TypedParamValue.int(1500, i32) },
    { id: 'SERIAL0_BAUD', value: TypedParamValue.int(115, i32) },
    { id: 'SYSID_THISMAV', value: TypedParamValue.int(1, MavParamType.INT16) },
    { id: 'WPNAV_SPEED', value: TypedParamValue.real(1000.0, r32) },
    { id: 'ATC_ANG_RLL_P', value: TypedParamValue.real(4.5, r32) },
    { id: 'ATC_RAT_RLL_D', value: TypedParamValue.real(0.0036, r32) },
    { id: 'ATC_RAT_RLL_I', value: TypedParamValue.real(0.135, r32) },
    { id: 'ATC_RAT_RLL_P', value: TypedParamValue.real(0.135, r32) },
    { id: 'BATT_MONITOR', value: TypedParamValue.int(4, MavParamType.INT8) },
    { id: 'FENCE_ACTION', value: TypedParamValue.int(1, MavParamType.INT8) },
    { id: 'FENCE_ALT_MAX', value: TypedParamValue.real(100.0, r32) },
    { id: 'FENCE_ALT_MIN', value: TypedParamValue.real(-10.0, r32) },
    { id: 'FENCE_MARGIN', value: TypedParamValue.real(2.0, r32) },
    { id: 'FENCE_TYPE', value: TypedParamValue.int(7, MavParamType.INT8) },
    { id: 'FS_GCS_ENABLE', value: TypedParamValue.int(0, MavParamType.INT8) },
    { id: 'FS_THR_VALUE', value: TypedParamValue.int(975, MavParamType.INT16) },
    ...modeAndFrameParams(),
  ]
}

/**
 * The interval (ms) SET_MESSAGE_INTERVAL asks for: -1 for off, 0 for the default (the tick), at least 1.
 *
 * @param microseconds the interval asked for (µs)
 * @returns the interval (ms)
 */
function intervalMsOf(microseconds: number): number {
  if (microseconds <= 0) {
    return microseconds < 0 ? -1 : 0
  }

  return Math.max(1, Math.floor(microseconds / 1000))
}

/**
 * The interval (ms) REQUEST_DATA_STREAM asks for: -1 for a stop, 0 for the default (the tick), at least 1.
 *
 * @param start whether the stream is started
 * @param hz the rate asked for
 * @returns the interval (ms)
 */
function streamMsOf(start: boolean, hz: number): number {
  if (!start) {
    return -1
  }

  return hz <= 0 ? 0 : Math.max(1, Math.floor(1000 / hz))
}

/**
 * Calls `f` with the message of `r` when it is a `type`.
 *
 * @param type the message class
 * @param f what to do with it
 * @returns a handler that says whether it was one
 */
function when<T>(type: abstract new (...args: never[]) => T, f: (m: T, r: Received) => void): (r: Received) => boolean {
  return r => {
    const m = r.message
    if (!(m instanceof type)) {
      return false
    }
    f(m, r)

    return true
  }
}

/**
 * Whether a command asks for AUTOPILOT_VERSION.
 *
 * @param m the command
 * @returns true when it does
 */
function wantsVersion(m: CommandLong): boolean {
  return (m.command === MavCmd.REQUEST_MESSAGE && m.param1 === AutopilotVersion.MSG_ID)
    || m.command === MavCmd.REQUEST_AUTOPILOT_CAPABILITIES
}

/**
 * Whether a read reads nothing: a size of 0, or an offset at or after the end of the file.
 *
 * @param req the read
 * @param file the file
 * @returns true when it does
 */
function atEnd(req: FtpPacket, file: Uint8Array): boolean {
  return req.size === 0 || req.offset >= file.length
}

/**
 * The key of the cached reply to one sender on one session.
 *
 * @param to the sender
 * @param session the session
 * @returns the key
 */
function ftpCacheKey(to: Target, session: number): string {
  return `${to.system}:${to.component}:${session}`
}

/**
 * The FTP packet of a message, or null when it isn't one.
 *
 * @param m the message
 * @returns the packet, or null
 */
function ftpRequestOf(m: FileTransferProtocol): FtpPacket | null {
  try {
    return ftpPacketOf(m)
  } catch (error) {
    if (error instanceof FtpError) {
      return null
    }
    throw error
  }
}

/**
 * Whether a session is open and was used in the last 3 s.
 *
 * @param s the session, if any
 * @returns true when it is in use
 */
function inUse(s: FtpSession | undefined): boolean {
  return s !== undefined && Date.now() - s.lastAt <= FTP_IDLE_MS
}

/**
 * How the vehicle moved between two places (latitudes and longitudes in degrees × 1e7, heights in metres).
 *
 * @param from where it was
 * @param from.lat its latitude
 * @param from.lon its longitude
 * @param from.height its height
 * @param to where it is
 * @param to.lat its latitude
 * @param to.lon its longitude
 * @param to.height its height
 * @param seconds the time between them
 * @returns ground speed (m/s), heading (degrees, 0 when still) and climb (m/s)
 */
export function motionOf(
  from: { lat: number, lon: number, height: number },
  to: { lat: number, lon: number, height: number },
  seconds: number,
): { speed: number, heading: number, climb: number } {
  const metresPerE7 = 0.011_131_95
  const north = (to.lat - from.lat) * metresPerE7
  const east = (to.lon - from.lon) * metresPerE7 * Math.cos(to.lat / 1e7 * Math.PI / 180)
  const time = Math.max(seconds, 1e-3)
  const heading = (Math.atan2(east, north) * 180 / Math.PI + 360) % 360

  return { speed: Math.hypot(north, east) / time, heading, climb: (to.height - from.height) / time }
}

/** How long the vehicle is quiet when it reboots on MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN (ms). */
export const REBOOT_QUIET_MS = 2000

/** A simulated ArduPilot Copter. */
export class SimulatedAutopilot {
  /** Its connection. */
  readonly conn: MavLinkConnection
  /** Telemetry ticks so far (the battery drains and the vehicle sways with them). */
  ticks = 0
  /** Parameter writes it rounds to whole numbers (an autopilot that changes what it's given). */
  rounding: string[] = []
  /** Whether it answers requests for AUTOPILOT_VERSION (an old autopilot may not). */
  answersVersion = true
  /** Whether it answers SET_MESSAGE_INTERVAL with UNSUPPORTED (a vehicle that only has data streams). */
  rejectIntervals = false
  /**
   * Whether SYS_STATUS and ATTITUDE come at each tick when nothing was asked for them (the default). Set it to false for
   * an ArduPilot on a new link, which sends only heartbeats until it is asked, and forgets what it was asked when it
   * reboots.
   */
  streaming = true
  /**
   * Whether the roll rate follows a script (simrate.ts): ATTITUDE says the actual roll rate in `rollspeed`, and
   * ATTITUDE_TARGET (which comes only when it was asked for, with SET_MESSAGE_INTERVAL: ArduPilot sends it in no stream)
   * says the desired one. Off, `rollspeed` is 0 and ATTITUDE_TARGET has a rate of 0.
   */
  rateScript = false
  /** How many times SYSTEM_TIME was asked for with MAV_CMD_REQUEST_MESSAGE. */
  systemTimeRequests = 0
  /** Whether it was stopped: what it still reads is ignored, and no timer is started. */
  stopped = false
  /** How many TIMESYNC requests it has answered. */
  timeSyncs = 0
  /**
   * The intervals it was asked for, by message id: milliseconds between messages, -1 for off. A message with none comes
   * at each tick.
   */
  readonly intervals = new Map<number, number>()
  /** The stream rates it was asked for (Hz), by MAV_DATA_STREAM id; 0 for a stream that was stopped. */
  readonly streams = new Map<number, number>()
  /** How many times it has rebooted. */
  reboots = 0
  /** The telemetry timer. */
  private timer?: ReturnType<typeof setInterval>
  /** The timer that ends a reboot's quiet time. */
  private downTimer?: ReturnType<typeof setTimeout>
  /** One timer per message that has an interval of its own. */
  private readonly timers = new Map<number, ReturnType<typeof setInterval>>()
  /** When the vehicle booted (ms since 1970): a test sets it back to see what a long uptime does to the 32-bit times. */
  bootedAt = Date.now()
  /** Whether it is quiet (after a reboot, or set by hand): it sends nothing and hears nothing. */
  down = false
  /**
   * Whether it has MAVLink FTP (the capability bit in AUTOPILOT_VERSION, and the server for "@PARAM/param.pck"). A
   * vehicle without it (a small board, `BRD_OPTIONS` bit 1) ignores FILE_TRANSFER_PROTOCOL.
   */
  ftp = true
  /**
   * How the FTP server misbehaves, for tests: `ok`; `unsupported` (every open fails with ENOENT, though the capability
   * is set); `silent` (it never answers an FTP request); `corrupt` (the file has a wrong magic); `incomplete` (the file
   * says the vehicle has more parameters than it holds); `busy` (every open: no session free); `einval` (every read:
   * EINVAL); `repeat` and `endless` (a burst that sends the first chunk again and again, or chunks at ever higher offsets
   * with no end, until the mode is changed); `oldlist` (firmware without ListDirectoryWithTime: UNKNOWN_COMMAND, and a
   * listing whose entries end in two NULs), `failwithtime` (the same, answered with Fail, as Copter-4.7.2 does),
   * `padlist` (zero padding to a full packet), `nocrc` (no CalcFileCRC32) and `badcrc` (a wrong CRC), `relist` and
   * `emptylist` (a listing that repeats its first page, or answers with nothing and no end).
   */
  ftpMode = 'ok'
  /** The share of FTP packets it drops on their way out, in percent (a lossy link), from a seeded sequence. */
  ftpLoss = 0
  /** A burst stops after this many packets, with no end (a link that did not drain: the client must ask again). 0: never. */
  ftpStallAfter = 0
  /** The offset of the one chunk the server never sends, in a burst or a read (-1: none). */
  ftpDrop = -1
  /** Serve these bytes as the file instead of the packed parameter file (to test a reader with files of a given length). */
  ftpFile: Uint8Array | null = null
  /**
   * The files of the vehicle's file system besides the parameter file, by full path ("/APM/LOGS/00000001.BIN"): what
   * ListDirectory lists. The directories are the ones the paths run through, and `fsDirs` (empty ones).
   */
  readonly fsFiles = new Map<string, Uint8Array>()
  /** When a file was made (seconds since 1970), by path; a file with none has none to give. */
  readonly fsTimes = new Map<string, number>()
  /** Directories that exist with nothing in them. */
  readonly fsDirs: string[] = []
  /** The most entries one reply of ListDirectory carries (0: as many as fit in a packet), to make a listing take many pages. */
  ftpListPage = 0
  /** How many requests for a listing it answers with Fail before it answers properly (a vehicle that objects to a session). */
  ftpFailLists = 0
  /** How many requests for a CRC it answers with Fail before it answers properly. */
  ftpFailCrcs = 0
  /** What the FTP server was asked, one line each: "<opcode> s<session> o<offset> n<size>". */
  readonly ftpLog: string[] = []
  /** How many bursts it started. */
  ftpBursts = 0
  private readonly ftpSessions = new Map<number, FtpSession>()
  private readonly ftpWriting = new Map<number, string>()
  private ftpSeed = 4242
  private readonly ftpCache = new Map<string, FtpCached>()
  /**
   * The MAVLink log protocol (LOG_REQUEST_LIST ...) over the same `/logs/NNNNNNNN.BIN` files as FTP: see simlogs.ts,
   * which has its faults (loss, a stall, one packet dropped once, silence, corruption) and the rule that it is ignored
   * while armed.
   */
  readonly logs: SimLogs
  /** Calibration (MAV_CMD_PREFLIGHT_CALIBRATION, the vehicle asking for positions): see simcal.ts. Refused while armed. */
  readonly calibration: SimCalibration
  /**
   * Compass calibration (MAV_CMD_DO_START_MAG_CAL, MAG_CAL_PROGRESS and MAG_CAL_REPORT): see simcompass.ts. Refused
   * while armed.
   */
  readonly compass: SimCompass
  /**
   * The pulses (µs) of the channels of the radio, one for each: sent as RC_CHANNELS at each tick when `rcStream` is on
   * (off: nothing).
   */
  rc: number[] = [1500, 1500, 1000, 1500, 1000, 1000, 1000, 1000]
  /** Whether RC_CHANNELS is sent at each tick: a REQUEST_DATA_STREAM for RC_CHANNELS or ALL turns it on (and off). */
  rcStream = false
  /**
   * RC_CHANNELS_OVERRIDE as ArduPilot takes it (the sender's system id, RC_OVERRIDE_TIME, release): see simrc.ts. With an
   * override on, RC_CHANNELS says its pulses in place of those of `rc` while they last.
   */
  readonly rcOverride: SimRc
  /**
   * The motor test (MAV_CMD_DO_MOTOR_TEST): see simmotor.ts. Refused when not landed; accepted while armed, as
   * ArduPilot does.
   */
  readonly motors: SimMotors
  /**
   * Missions, fences and rally points (MISSION_COUNT, MISSION_REQUEST, MISSION_ITEM_INT, MISSION_ACK, MISSION_CLEAR_ALL,
   * DO_SET_MISSION_CURRENT) as ArduPilot does them, and a scripted flight of the mission: see simmission.ts.
   */
  readonly missions: SimMissions
  /** SERVO_OUTPUT_RAW (the outputs of the motors, `motors.outputs()`) at each tick when on (off: nothing). */
  servoStream = false
  /**
   * Arming, flight modes, pause and the pre-arm checks (COMPONENT_ARM_DISARM, DO_SET_MODE, DO_PAUSE_CONTINUE,
   * RUN_PREARM_CHECKS): see simcontrol.ts. By itself the vehicle arms at its third tick; a `prearm` text makes an arm
   * FAILED with "PreArm: <text>".
   */
  readonly control: SimControl
  /** SERIAL_CONTROL: a tiny shell (DEV_SHELL) and a loopback plug on every serial port: see simserial.ts. */
  readonly serial: SimSerial
  /**
   * Whether GLOBAL_POSITION_INT (where the simulated vehicle is, `control.lat`, `control.lon`, `control.height`) is sent
   * at each tick (off: nothing).
   */
  positionStream = false
  /**
   * Whether what a HUD and a map need besides the position (VFR_HUD and GPS_RAW_INT at each tick, HOME_POSITION every
   * tenth) is sent (off: nothing). A REQUEST_DATA_STREAM for POSITION, EXTRA2 or ALL turns it and `positionStream` on,
   * as ArduPilot starts those streams. Not in pikoc-mavlink: added for Flight Deck's demo mode.
   */
  flightStream = false
  /** Where the vehicle was at the last flight stream, for its heading and ground speed. */
  private lastPlace: { lat: number, lon: number, height: number } | null = null
  /** MAVLink 2 signing: SETUP_SIGNING, signed telemetry, and the packets it takes (simsigning.ts). */
  readonly signing: SimSigning
  /** The time between ticks (ms), as `start` was given it: the vehicle moves by that much at each. */
  private tickMs = 1000
  /** When the last tick was (ms since 1970). */
  private tickAt = Date.now()
  /** What it does with the messages none of its parts took. */
  private readonly own: ((r: Received) => boolean)[]

  /**
   * A vehicle on the far end of `stream`.
   *
   * @param stream the byte stream
   * @param params its parameters
   * @param sysid its system id (1 by default). Like an autopilot it ignores a request addressed to another system or
   * component (0 means everyone).
   * @param compid its component id (1 by default)
   */
  constructor(stream: ByteStream, readonly params: SimParam[] = defaultSimParams(), readonly sysid = 1, readonly compid = 1) {
    const conn = new MavLinkConnection(stream, { protocol: new MavLinkProtocolV2(sysid, compid) })
    const forMe = (system: number, component: number): boolean => this.forMe(system, component)
    const armed = (): boolean => this.control.isArmed()
    this.conn = conn
    this.control = new SimControl(conn, () => this.ticks >= 3, forMe)
    this.logs = new SimLogs({ conn, files: this.fsFiles, times: this.fsTimes, armed, forMe })
    this.calibration = new SimCalibration(conn, armed, forMe)
    this.compass = new SimCompass(conn, armed, forMe)
    this.motors = new SimMotors(conn, armed, forMe)
    this.signing = new SimSigning(conn, forMe)
    this.rcOverride = new SimRc(forMe, () => this.rc)
    this.missions = new SimMissions({
      conn,
      armed,
      forMe,
      homeLat: () => this.control.homeLat,
      homeLon: () => this.control.homeLon,
      homeAmsl: () => this.control.homeAmsl,
    })
    this.serial = new SimSerial(conn, forMe)
    this.own = this.ownHandlers()
    conn.on(r => this.handle(r))
  }

  /**
   * What the vehicle itself does with each message.
   *
   * @returns the handlers
   */
  private ownHandlers(): ((r: Received) => boolean)[] {
    return [
      when(CommandLong, m => this.command(m)),
      when(RequestDataStream, m => this.dataStream(m)),
      when(ParamRequestList, m => this.paramList(m)),
      when(ParamRequestRead, m => this.paramRead(m)),
      when(FileTransferProtocol, (m, r) => this.fileTransfer(m, r)),
      when(TimeSync, (m, r) => this.answerTimeSync(m, r)),
      when(ParamSet, m => this.paramSet(m)),
    ]
  }

  /**
   * Puts log `number` (1 and up) in the vehicle's `/logs` directory: what FTP lists and the log protocol serves.
   *
   * @param number the log's number
   * @param bytes the log
   * @param timeUtc when it was made (seconds since 1970; 0 for none)
   */
  addLog(number: number, bytes: Uint8Array, timeUtc = 0): void {
    const path = `/logs/${String(number).padStart(8, '0')}.BIN`
    this.fsFiles.set(path, bytes)

    if (timeUtc > 0) {
      this.fsTimes.set(path, timeUtc)
    }
  }

  /**
   * Whether a request with this target is for this vehicle.
   *
   * @param system the target system (0: everyone)
   * @param component the target component (0: everyone)
   * @returns true when it is
   */
  private forMe(system: number, component: number): boolean {
    return [system, component].every((id, i) => id === 0 || id === [this.sysid, this.compid][i])
  }

  /**
   * Sends a message, ignoring a failure.
   *
   * @param m the message
   */
  private say(m: MavLinkData): void {
    void sendQuietly(this.conn, m)
  }

  /**
   * Starts answering and sending telemetry every `intervalMs`.
   *
   * @param intervalMs the time between ticks (ms)
   */
  start(intervalMs = 1000): void {
    this.stopped = false
    void this.conn.run()
    this.tickMs = intervalMs
    this.tick()
    this.timer = setInterval(() => this.tick(), intervalMs)
  }

  /**
   * Changes a parameter as something else would (another ground station, the autopilot itself), and broadcasts its
   * PARAM_VALUE, as autopilots do.
   *
   * @param id the parameter
   * @param value its new value
   */
  change(id: string, value: TypedParamValue): void {
    const i = this.indexOf(id)
    if (i >= 0) {
      this.params[i] = written(this.params[i]!, value)
      this.send(i)
    }
  }

  /** Stops: it hears nothing more, its timers are cleared, and its connection is closed. */
  stop(): void {
    // (first: a message read before the stop is still handled after it, and must not start a timer that nothing clears)
    this.stopped = true
    this.logs.stop()
    this.calibration.stop()
    this.compass.stop()
    clearInterval(this.timer)
    clearTimeout(this.downTimer)
    this.stopTimers()
    this.conn.close()
  }

  /**
   * Reboots: every rate it was asked for is forgotten, the clock starts again and, for `downMs`, it says and hears
   * nothing (a link that is down while the autopilot starts).
   *
   * @param downMs how long it is quiet (ms)
   */
  reboot(downMs = 0): void {
    this.stopTimers()
    this.intervals.delete(SysStatus.MSG_ID)
    this.intervals.delete(Attitude.MSG_ID)
    this.streams.delete(MavDataStream.EXTENDED_STATUS)
    this.streams.delete(MavDataStream.EXTRA1)
    this.ticks = 0
    this.control.reset()
    this.bootedAt = Date.now()
    this.reboots += 1
    clearTimeout(this.downTimer)

    if (downMs > 0) {
      this.down = true
      this.downTimer = setTimeout(() => {
        this.down = false
      }, downMs)
    }
  }

  /** Clears the timers of the messages with an interval of their own. */
  private stopTimers(): void {
    for (const t of this.timers.values()) {
      clearInterval(t)
    }
    this.timers.clear()
  }

  /**
   * Gives a message its own interval: `ms` between messages, -1 for off, 0 for the tick again.
   *
   * @param id the message id
   * @param ms the interval
   */
  private applyInterval(id: number, ms: number): void {
    if (this.stopped) {
      return
    }
    clearInterval(this.timers.get(id))
    this.timers.delete(id)

    if (ms === 0) {
      this.intervals.delete(id)

      return
    }
    this.intervals.set(id, ms)

    if (ms > 0) {
      this.timers.set(id, setInterval(() => this.sendOwn(id), ms))
    }
  }

  /**
   * Sends a message that has an interval of its own.
   *
   * @param id the message id
   */
  private sendOwn(id: number): void {
    const senders = new Map<number, () => void>([
      [SysStatus.MSG_ID, () => this.sendStatus()],
      [Attitude.MSG_ID, () => this.sendAttitude()],
      [AttitudeTarget.MSG_ID, () => this.sendAttitudeTarget()],
    ])
    if (!this.down) {
      senders.get(id)?.()
    }
  }

  /**
   * The time since boot (ms).
   *
   * @returns the time since boot
   */
  private uptimeMs(): number {
    return Date.now() - this.bootedAt
  }

  /** SYS_STATUS: a battery that drains with the ticks. */
  private sendStatus(): void {
    const s = new SysStatus()
    s.voltageBattery = 12600 - this.ticks * 10
    s.batteryRemaining = Math.max(0, 100 - this.ticks)
    this.say(s)
  }

  /**
   * ATTITUDE: a vehicle that sways with the ticks (and between them, by the time since the last, so an ATTITUDE asked for
   * faster than the tick moves too), and the scripted roll rate.
   */
  private sendAttitude(): void {
    const a = new Attitude()
    a.timeBootMs = this.uptimeMs()
    const ticks = this.ticks + Math.min(1, (Date.now() - this.tickAt) / this.tickMs)
    a.roll = Math.fround(Math.sin(ticks / 5.0) * 0.0524)
    a.pitch = Math.fround(Math.cos(ticks / 7.0) * 0.0349)
    a.yaw = Math.fround(((ticks * 3) % 360) * Math.PI / 180.0)

    if (this.rateScript) {
      a.rollspeed = Math.fround(actualRate(a.timeBootMs))
    }
    this.say(a)
  }

  /** ATTITUDE_TARGET: the desired roll rate (the script's, when there is one) and a level attitude. */
  private sendAttitudeTarget(): void {
    const t = new AttitudeTarget()
    t.timeBootMs = this.uptimeMs()
    t.q = [1.0, 0.0, 0.0, 0.0]

    if (this.rateScript) {
      t.bodyRollRate = Math.fround(desiredRate(t.timeBootMs))
    }
    this.say(t)
  }

  /** HEARTBEAT: a quadrotor, armed or not, in the mode `control` says. */
  private sendHeartbeat(): void {
    const armed = this.control.isArmed()
    const h = new Heartbeat()
    h.type = MavType.QUADROTOR
    h.autopilot = MavAutopilot.ARDUPILOTMEGA
    h.baseMode = MavModeFlag.CUSTOM_MODE_ENABLED | (armed ? MavModeFlag.SAFETY_ARMED : 0)
    h.customMode = this.control.mode() // ArduCopter: LOITER (armed) or STABILIZE by default
    h.systemStatus = armed ? MavState.ACTIVE : MavState.STANDBY
    h.mavlinkVersion = 3
    this.say(h)
  }

  /**
   * Whether a message of a stream comes at each tick: streaming is on and it has no interval of its own.
   *
   * @param id the message id
   * @returns true when it comes at the tick
   */
  private atTick(id: number): boolean {
    return this.streaming && !this.intervals.has(id)
  }

  /** Sends what comes at each tick besides the heartbeat. */
  private sendStreams(): void {
    const streams: [boolean, () => void][] = [
      [this.atTick(SysStatus.MSG_ID), () => this.sendStatus()],
      [this.atTick(Attitude.MSG_ID), () => this.sendAttitude()],
      [this.rcStream, () => this.sendRc()],
      [this.servoStream, () => this.sendServo()],
    ]
    for (const [on, send] of streams) {
      if (on) {
        send()
      }
    }
  }

  /** One tick: the heartbeat and the telemetry, and the vehicle moves on. */
  private tick(): void {
    if (this.down) {
      return
    }
    this.tickAt = Date.now()
    this.sendHeartbeat()
    this.sendStreams()
    this.control.advance(this.tickMs / 1000.0)
    this.missions.update()

    if (this.positionStream) {
      this.sendPosition()
    }
    if (this.flightStream) {
      this.sendFlight()
    }
    this.ticks += 1
  }

  /** VFR_HUD and GPS_RAW_INT at each tick, HOME_POSITION every tenth: what a HUD and a map need. */
  sendFlight(): void {
    const c = this.control
    const place = { lat: c.lat, lon: c.lon, height: c.height }
    const motion = motionOf(this.lastPlace ?? place, place, this.tickMs / 1000)
    this.lastPlace = place
    const hud = new VfrHud()
    Object.assign(hud, { groundspeed: motion.speed, airspeed: motion.speed, heading: Math.round(motion.heading) })
    Object.assign(hud, { alt: c.height, climb: motion.climb, throttle: c.isArmed() ? 45 : 0 })
    this.say(hud)
    const gps = new GpsRawInt()
    Object.assign(gps, { fixType: GpsFixType.GPS_FIX_TYPE_3D_FIX, lat: Math.trunc(c.lat), lon: Math.trunc(c.lon) })
    Object.assign(gps, { alt: Math.round((c.homeAmsl + c.height) * 1000), eph: 80, epv: 120, satellitesVisible: 14 })
    this.say(gps)

    if (this.ticks % 10 === 0) {
      this.say(Object.assign(new HomePosition(), { latitude: c.homeLat, longitude: c.homeLon, altitude: c.homeAmsl * 1000 }))
    }
  }

  /** GLOBAL_POSITION_INT: where the simulated vehicle is. */
  sendPosition(): void {
    const g = new GlobalPositionInt()
    g.timeBootMs = this.uptimeMs()
    g.lat = Math.trunc(this.control.lat)
    g.lon = Math.trunc(this.control.lon)
    g.alt = Math.round(this.control.height * 1000.0)
    g.relativeAlt = Math.round(this.control.height * 1000.0)
    this.say(g)
  }

  /** SERVO_OUTPUT_RAW: the pulses of the 8 outputs of the main port (`motors.outputs()`). */
  sendServo(): void {
    const m = new ServoOutputRaw()
    // 32 bits of microseconds wrap after 71.6 minutes, as the vehicle's do.
    m.timeUsec = (this.uptimeMs() * 1000) % 2 ** 32
    m.port = 0
    // Missing outputs are 0.
    const o = [...this.motors.outputs(), ...new Array<number>(8).fill(0)]
    m.servo1Raw = o[0]!
    m.servo2Raw = o[1]!
    m.servo3Raw = o[2]!
    m.servo4Raw = o[3]!
    m.servo5Raw = o[4]!
    m.servo6Raw = o[5]!
    m.servo7Raw = o[6]!
    m.servo8Raw = o[7]!
    this.say(m)
  }

  /** RC_CHANNELS: the pulses of `rc` (the first 18), 65535 for the channels past them, rssi 100 %. */
  sendRc(): void {
    const m = new RcChannels()
    m.timeBootMs = this.uptimeMs()
    m.chancount = Math.min(this.rc.length, 18)
    const now = this.rcOverride.pulses()
    const p = (i: number): number => now[i] ?? 65535
    m.chan1Raw = p(0)
    m.chan2Raw = p(1)
    m.chan3Raw = p(2)
    m.chan4Raw = p(3)
    m.chan5Raw = p(4)
    m.chan6Raw = p(5)
    m.chan7Raw = p(6)
    m.chan8Raw = p(7)
    m.chan9Raw = p(8)
    m.chan10Raw = p(9)
    m.chan11Raw = p(10)
    m.chan12Raw = p(11)
    m.chan13Raw = p(12)
    m.chan14Raw = p(13)
    m.chan15Raw = p(14)
    m.chan16Raw = p(15)
    m.chan17Raw = p(16)
    m.chan18Raw = p(17)
    m.rssi = 100
    this.say(m)
  }

  /** SYSTEM_TIME: the time now and since boot. */
  private sendSystemTime(): void {
    const t = new SystemTime()
    t.timeUnixUsec = BigInt(Date.now()) * 1000n
    t.timeBootMs = this.uptimeMs()
    this.say(t)
  }

  /**
   * Handles a message: its parts first (signing, logs, calibration ...), then what the vehicle does itself.
   *
   * @param r the message
   */
  private handle(r: Received): void {
    if (this.stopped || this.down) {
      return
    }
    const parts = [
      this.signing,
      this.logs,
      this.calibration,
      this.compass,
      this.motors,
      this.rcOverride,
      this.missions,
      this.control,
      this.serial,
    ]
    if (!parts.some(p => p.handle(r))) {
      this.own.some(h => h(r))
    }
  }

  /**
   * Acknowledges a command.
   *
   * @param command the command
   * @param result the MAV_RESULT
   */
  private ack(command: number, result: number): void {
    const ack = new CommandAck()
    ack.command = command
    ack.result = result
    this.say(ack)
  }

  /**
   * COMMAND_LONG: SYSTEM_TIME and AUTOPILOT_VERSION when asked for, SET_MESSAGE_INTERVAL, and the reboot. Anything else is
   * not answered.
   *
   * @param m the command
   */
  private command(m: CommandLong): void {
    const answers: [(m: CommandLong) => boolean, (m: CommandLong) => void][] = [
      [c => c.command === MavCmd.REQUEST_MESSAGE && c.param1 === SystemTime.MSG_ID, c => this.answerSystemTime(c)],
      [c => c.command === MavCmd.SET_MESSAGE_INTERVAL, c => this.setMessageInterval(c)],
      [c => wantsVersion(c) && this.answersVersion, c => this.answerVersion(c)],
      [c => c.command === MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, c => this.rebootCommand(c)],
    ]
    if (this.forMe(m.targetSystem, m.targetComponent)) {
      answers.find(([asks]) => asks(m))?.[1](m)
    }
  }

  /**
   * MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN: refused (FAILED) while armed, as ArduPilot does without the force; else acked, and
   * the vehicle reboots (`reboot`), quiet for `REBOOT_QUIET_MS`.
   *
   * @param m the command
   */
  private rebootCommand(m: CommandLong): void {
    if (this.control.isArmed()) {
      this.ack(m.command, MavResult.FAILED)

      return
    }
    this.ack(m.command, MavResult.ACCEPTED)
    setTimeout(() => this.reboot(REBOOT_QUIET_MS), 0)
  }

  /**
   * Answers a request for SYSTEM_TIME.
   *
   * @param m the request
   */
  private answerSystemTime(m: CommandLong): void {
    this.systemTimeRequests += 1
    this.ack(m.command, MavResult.ACCEPTED)
    this.sendSystemTime()
  }

  /**
   * SET_MESSAGE_INTERVAL: honoured for the messages it sends on its own (ATTITUDE_TARGET only when asked for), unless it
   * is set to refuse.
   *
   * @param m the command
   */
  private setMessageInterval(m: CommandLong): void {
    const id = Math.trunc(m.param1)
    const own = [SysStatus.MSG_ID, Attitude.MSG_ID, AttitudeTarget.MSG_ID]
    const accepted = !this.rejectIntervals && own.includes(id)
    if (accepted) {
      this.applyInterval(id, intervalMsOf(Math.trunc(m.param2)))
    }
    this.ack(m.command, accepted ? MavResult.ACCEPTED : MavResult.UNSUPPORTED)
  }

  /**
   * Answers a request for AUTOPILOT_VERSION.
   *
   * @param m the request
   */
  private answerVersion(m: CommandLong): void {
    this.ack(m.command, MavResult.ACCEPTED)
    const v = new AutopilotVersion()
    v.capabilities = BigInt(MavProtocolCapability.PARAM_ENCODE_C_CAST | MavProtocolCapability.MAVLINK2
      | MavProtocolCapability.MISSION_INT | MavProtocolCapability.COMMAND_INT
      | (this.ftp ? MavProtocolCapability.FTP : 0))
    v.flightSwVersion = 0x040507FF // 4.5.7 official (FIRMWARE_VERSION_TYPE_OFFICIAL in the last byte)
    this.say(v)
  }

  /**
   * REQUEST_DATA_STREAM: no acknowledgement, as in the protocol. A stream's rate goes to the messages it holds here.
   *
   * @param m the request
   */
  private dataStream(m: RequestDataStream): void {
    if (!this.forMe(m.targetSystem, m.targetComponent)) {
      return
    }
    const start = m.startStop !== 0
    const ms = streamMsOf(start, m.reqMessageRate)
    const held: [number, number][] = [[MavDataStream.EXTENDED_STATUS, SysStatus.MSG_ID], [MavDataStream.EXTRA1, Attitude.MSG_ID]]
    for (const [stream, id] of held.filter(([s]) => [s, MavDataStream.ALL].includes(m.reqStreamId))) {
      this.streams.set(stream, start ? m.reqMessageRate : 0)
      this.applyInterval(id, ms)
    }

    this.flightStreams(m.reqStreamId, start)
  }

  /**
   * Starts or stops the position and flight streams, for a request of POSITION, EXTRA2 or ALL, and RC_CHANNELS for one of
   * RC_CHANNELS or ALL.
   *
   * @param stream the stream asked for
   * @param start whether to start it
   */
  private flightStreams(stream: number, start: boolean): void {
    if ([MavDataStream.ALL, MavDataStream.POSITION, MavDataStream.EXTRA2].includes(stream)) {
      this.positionStream = start
      this.flightStream = start
    }
    if ([MavDataStream.ALL, MavDataStream.RC_CHANNELS].includes(stream)) {
      this.rcStream = start
    }
  }

  /**
   * PARAM_REQUEST_LIST: every parameter.
   *
   * @param m the request
   */
  private paramList(m: ParamRequestList): void {
    if (this.forMe(m.targetSystem, m.targetComponent)) {
      this.params.forEach((_, i) => this.send(i))
    }
  }

  /**
   * PARAM_REQUEST_READ: one parameter, by index or (an index of -1) by name.
   *
   * @param m the request
   */
  private paramRead(m: ParamRequestRead): void {
    const i = m.paramIndex >= 0 ? m.paramIndex : this.indexOf(m.paramId)
    if (this.forMe(m.targetSystem, m.targetComponent) && this.params[i] !== undefined) {
      this.send(i)
    }
  }

  /**
   * PARAM_SET: the parameter written (rounded, for those in `rounding`), and its PARAM_VALUE.
   *
   * @param m the request
   */
  private paramSet(m: ParamSet): void {
    const i = this.indexOf(m.paramId)
    const p = this.params[i]
    if (this.forMe(m.targetSystem, m.targetComponent) && p !== undefined) {
      const v = decodeParam(m.paramValue, m.paramType, ParamEncoding.CCast)
      this.params[i] = written(p, this.rounded(p.id, v))
      this.send(i)
    }
  }

  /**
   * FILE_TRANSFER_PROTOCOL for this vehicle, when it has FTP.
   *
   * @param m the message
   * @param r the message with its header
   */
  private fileTransfer(m: FileTransferProtocol, r: Received): void {
    if (this.ftp && this.forMe(m.targetSystem, m.targetComponent)) {
      // Answers go to whoever asked: its system and component are in the header of the request.
      const req = ftpRequestOf(m)
      if (req !== null) {
        this.ftpHandle(req, { system: r.packet.header.sysid, component: r.packet.header.compid })
      }
    }
  }

  /**
   * Answers a TIMESYNC request as ArduPilot does (https://mavlink.io/en/services/timesync.html): a request has `tc1` 0,
   * and the answer has the vehicle's time in `tc1` (ns since it booted), `ts1` mirrored, and the target the one who
   * asked. An answer (`tc1` not 0), or a request for another system, is not answered.
   *
   * @param m the request
   * @param r the request with its header
   */
  private answerTimeSync(m: TimeSync, r: Received): void {
    if (m.tc1 !== 0n || !this.forMe(m.targetSystem, m.targetComponent)) {
      return
    }
    this.timeSyncs += 1
    const out = new TimeSync()
    const tc1 = BigInt(this.uptimeMs()) * 1_000_000n
    out.tc1 = tc1 === 0n ? 1n : tc1
    out.ts1 = m.ts1
    out.targetSystem = r.packet.header.sysid
    out.targetComponent = r.packet.header.compid
    this.say(out)
  }

  // --- MAVLink FTP: the packed parameter file, "@PARAM/param.pck", as ArduPilot serves it, and the file system ---

  /**
   * How many FTP sessions are open.
   *
   * @returns how many
   */
  openFtpSessions(): number {
    return this.ftpSessions.size
  }

  /**
   * The next number of a seeded sequence (the same loss on every run).
   *
   * @param n the bound
   * @returns a number from 0 to `n` - 1
   */
  private ftpRandom(n: number): number {
    this.ftpSeed = (Math.imul(this.ftpSeed, 1103515245) + 12345) & 0x7FFFFFFF

    return (this.ftpSeed >> 8) % n
  }

  /**
   * Whether the next FTP packet is lost on its way out.
   *
   * @returns true when it is
   */
  private ftpLost(): boolean {
    return this.ftpLoss > 0 && this.ftpRandom(100) < this.ftpLoss
  }

  /**
   * Sends an FTP reply unless it is lost on its way out.
   *
   * @param message the reply
   */
  private ftpSend(message: FileTransferProtocol): void {
    if (!this.ftpLost()) {
      this.say(message)
    }
  }

  /**
   * Sends a reply to the FTP request `ask`: Ack or Nack, with `data`, to whoever asked (its system and component). The
   * reply is kept to answer a repeat of the request with (`remember`), also when it is lost on its way out.
   *
   * @param ask the request
   * @param opcode Ack or Nack
   * @param data its data
   * @param options its sequence number, offset, burst_complete, and whether it is kept
   */
  private ftpReply(ask: FtpAsk, opcode: number, data: Uint8Array, options: FtpReplyOptions): void {
    const o = { offset: 0, burstComplete: false, remember: true, ...options }
    const p = new FtpPacket()
    p.seq = o.seq & 0xFFFF
    p.session = ask.req.session
    p.opcode = opcode
    p.reqOpcode = ask.req.opcode
    p.size = data.length
    p.data = data
    p.offset = o.offset
    p.burstComplete = o.burstComplete

    try {
      const message = ftpMessage(ask.to, p)
      if (o.remember) {
        this.ftpCache.set(ftpCacheKey(ask.to, ask.req.session), new FtpCached(ask.req.seq, message))
      }
      this.ftpSend(message)
    } catch (error) {
      if (!(error instanceof FtpError)) {
        throw error
      }
    }
  }

  /**
   * An Ack to `ask`, its sequence number the request's plus one.
   *
   * @param ask the request
   * @param data its data
   * @param offset the offset it says
   */
  private ftpAck(ask: FtpAsk, data: Uint8Array, offset = 0): void {
    this.ftpReply(ask, FtpOpcode.ACK, data, { seq: ask.req.seq + 1, offset })
  }

  /**
   * A Nack to `ask`.
   *
   * @param ask the request
   * @param error the error (MAV_FTP_ERR)
   * @param errno the errno, for FAIL_ERRNO
   */
  private ftpNack(ask: FtpAsk, error: number, errno = 0): void {
    const data = Uint8Array.from(error === FtpNack.FAIL_ERRNO ? [error, errno] : [error])
    // "No session free" is not kept: the same request asked again may well find one.
    this.ftpReply(ask, FtpOpcode.NACK, data, {
      seq: ask.req.seq + 1,
      offset: ask.req.offset,
      remember: error !== FtpNack.NO_SESSIONS_AVAILABLE,
    })
  }

  /**
   * What the FTP server does with each opcode.
   *
   * @returns the handlers, by opcode
   */
  private ftpHandlers(): Map<number, (ask: FtpAsk) => void> {
    return new Map<number, (ask: FtpAsk) => void>([
      [FtpOpcode.RESET_SESSIONS, ask => this.ftpReset(ask)],
      [FtpOpcode.OPEN_FILE_RO, ask => this.ftpOpen(ask)],
      [FtpOpcode.LIST_DIRECTORY, ask => this.ftpList(ask, false)],
      [FtpOpcode.LIST_DIRECTORY_WITH_TIME, ask => this.ftpListWithTime(ask)],
      [FtpOpcode.CALC_FILE_CRC32, ask => this.ftpCrc(ask)],
      [FtpOpcode.READ_FILE, ask => this.ftpRead(ask)],
      [FtpOpcode.BURST_READ_FILE, ask => this.ftpBurst(ask)],
      [FtpOpcode.TERMINATE_SESSION, ask => this.ftpTerminate(ask)],
      [FtpOpcode.CREATE_FILE, ask => this.ftpCreate(ask)],
      [FtpOpcode.WRITE_FILE, ask => this.ftpWrite(ask)],
      [FtpOpcode.REMOVE_FILE, ask => this.ftpDone(ask, this.fsFiles.delete(textOf(ask.req.data)))],
      [FtpOpcode.CREATE_DIRECTORY, ask => this.ftpDone(ask, this.fsDirs.push(textOf(ask.req.data)) > 0)],
      [FtpOpcode.REMOVE_DIRECTORY, ask => this.ftpDone(ask, this.fsRemoveDir(textOf(ask.req.data)))],
      [FtpOpcode.RENAME, ask => this.ftpDone(ask, this.fsRename(textOf(ask.req.data)))],
    ])
  }

  /**
   * Handles an FTP request.
   *
   * @param req the request
   * @param from who sent it
   */
  private ftpHandle(req: FtpPacket, from: Target): void {
    this.ftpLog.push(`${req.opcode} s${req.session} o${req.offset} n${req.size}`)
    const ask = new FtpAsk(req, from)
    if (this.ftpMode === 'silent' || this.ftpRepeated(ask)) {
      return
    }
    const handler = this.ftpHandlers().get(req.opcode) ?? ((a: FtpAsk): void => this.ftpNack(a, FtpNack.UNKNOWN_COMMAND))
    handler(ask)
  }

  /**
   * Answers a repeated request (the same sender, session and sequence number as the last answered) from the cache. A
   * burst starts a new one every time, and is never resent from the cache.
   *
   * @param ask the request
   * @returns true when it was a repeat, answered
   */
  private ftpRepeated(ask: FtpAsk): boolean {
    const key = ftpCacheKey(ask.to, ask.req.session)
    if (ask.req.opcode === FtpOpcode.BURST_READ_FILE) {
      this.ftpCache.delete(key)

      return false
    }
    const cached = this.ftpCache.get(key)
    if (cached?.seq !== ask.req.seq) {
      return false
    }
    this.ftpSend(cached.message)

    return true
  }

  /**
   * Answers a change of the files.
   *
   * @param ask the request
   * @param done whether it was made
   */
  private ftpDone(ask: FtpAsk, done: boolean): void {
    if (done) {
      this.ftpAck(ask, new Uint8Array(0))
    } else {
      this.ftpNack(ask, FtpNack.FAIL_ERRNO, ENOENT)
    }
  }

  /**
   * CreateFile: an empty file, open for writing.
   *
   * @param ask the request
   */
  private ftpCreate(ask: FtpAsk): void {
    const path = textOf(ask.req.data)
    this.fsFiles.set(path, new Uint8Array(0))
    this.ftpWriting.set(ask.req.session, path)
    this.ftpAck(ask, new Uint8Array(0))
  }

  /**
   * WriteFile: bytes at an offset of the file that is open.
   *
   * @param ask the request
   */
  private ftpWrite(ask: FtpAsk): void {
    const path = this.ftpWriting.get(ask.req.session)
    if (path === undefined) {
      this.ftpNack(ask, FtpNack.INVALID_SESSION)

      return
    }
    const { offset, data } = ask.req
    const old = this.fsFiles.get(path)!
    const file = new Uint8Array(Math.max(old.length, offset + data.length))
    file.set(old)
    file.set(data, offset)
    this.fsFiles.set(path, file)
    this.ftpAck(ask, new Uint8Array(0), offset)
  }

  /**
   * Removes a directory, when it is empty.
   *
   * @param path the directory
   * @returns true when it was
   */
  private fsRemoveDir(path: string): boolean {
    const at = this.fsDirs.indexOf(path)
    const used = [...this.fsFiles.keys()].some(file => file.startsWith(`${path}/`))
    if (at < 0 || used) {
      return false
    }
    this.fsDirs.splice(at, 1)

    return true
  }

  /**
   * Renames a file.
   *
   * @param names what it is called and what it is to be called, with a NUL between
   * @returns true when there was one
   */
  private fsRename(names: string): boolean {
    const [from = '', to = ''] = names.split('\0')
    const file = this.fsFiles.get(from)
    if (file === undefined) {
      return false
    }
    this.fsFiles.set(to, file)

    return this.fsFiles.delete(from)
  }

  /**
   * ResetSessions: every session closed.
   *
   * @param ask the request
   */
  private ftpReset(ask: FtpAsk): void {
    this.ftpSessions.clear()
    this.ftpWriting.clear()
    this.ftpAck(ask, new Uint8Array(0))
  }

  /**
   * TerminateSession: always an Ack, whether or not the session was open (as the vehicle's is).
   *
   * @param ask the request
   */
  private ftpTerminate(ask: FtpAsk): void {
    this.ftpSessions.delete(ask.req.session)
    this.ftpWriting.delete(ask.req.session)
    this.ftpAck(ask, new Uint8Array(0))
  }

  /**
   * ListDirectoryWithTime; firmware from before it (mode `oldlist`) does not know the opcode.
   *
   * @param ask the request
   */
  private ftpListWithTime(ask: FtpAsk): void {
    if (this.ftpMode === 'oldlist') {
      this.ftpNack(ask, FtpNack.UNKNOWN_COMMAND)
    } else {
      this.ftpList(ask, true)
    }
  }

  /**
   * Every directory of the file system but the root: those the paths of the files run through, and the empty ones, in
   * the order they are first met.
   *
   * @returns the directories
   */
  private fsAllDirs(): Set<string> {
    const dirs = new Set<string>()
    for (const start of [...[...this.fsFiles.keys()].map(fsParent), ...this.fsDirs]) {
      for (let d = start; d !== '/' && d.length > 0; d = fsParent(d)) {
        dirs.add(d)
      }
    }

    return dirs
  }

  /**
   * The entries of the directory `dir` as the vehicle writes them, or null when there is no such directory.
   * ListDirectory writes `F<name>\t<size>` and `D<name>` (a name with a tab in it as it is, which a reader cannot tell
   * from a size: ArduPilot does that); ListDirectoryWithTime writes `F<name>\t<size>\t<mtime>`, `D<name>\t0\t<mtime>` and
   * `S` for a name with a tab. The mtime is 0 where the vehicle has no time for the file.
   *
   * @param dir the directory
   * @param withTime whether ListDirectoryWithTime
   * @returns the entries, or null
   */
  private fsEntries(dir: string, withTime: boolean): string[] | null {
    const all = this.fsAllDirs()
    if (dir !== '/' && !all.has(dir)) {
      return null
    }
    const files = [...this.fsFiles].filter(([path]) => fsParent(path) === dir).map(([path, file]) => fsEntry({
      kind: 'F', name: fsName(path, dir), size: file.length, mtime: this.fsTimes.get(path) ?? 0,
    }, withTime))
    const dirs = [...all].filter(d => fsParent(d) === dir).map(d => fsEntry({
      kind: 'D', name: fsName(d, dir), size: 0, mtime: 0,
    }, withTime))

    return [...files, ...dirs]
  }

  /**
   * Whether a request for a listing is refused with Fail: firmware that answers the opcode it has no code for
   * (ListDirectoryWithTime, in mode `failwithtime`), and a vehicle that refuses the next `ftpFailLists` requests.
   *
   * @param withTime whether ListDirectoryWithTime
   * @returns true when it is refused
   */
  private ftpRefusesList(withTime: boolean): boolean {
    if (this.ftpMode === 'failwithtime' && withTime) {
      return true
    }
    if (this.ftpFailLists > 0) {
      this.ftpFailLists -= 1

      return true
    }

    return false
  }

  /**
   * What ends an entry of a listing: a NUL, two for Copter-4.7.2 (modes `oldlist` and `failwithtime`, as captured from
   * it).
   *
   * @returns the bytes
   */
  private ftpListEnd(): number[] {
    return ['oldlist', 'failwithtime'].includes(this.ftpMode) ? [0, 0] : [0]
  }

  /**
   * The bytes of one page of a listing from entry `from`: as many entries as fit in a packet (or `ftpListPage`), each
   * ending in a NUL (two for Copter-4.7.2, modes `oldlist` and `failwithtime`, as captured from it).
   *
   * @param entries the entries
   * @param from the first entry
   * @returns the bytes
   */
  private ftpListBytes(entries: string[], from: number): number[] {
    const end = this.ftpListEnd()
    const most = this.ftpListPage === 0 ? entries.length : this.ftpListPage
    const bytes: number[] = []
    for (const entry of entries.slice(from, from + most)) {
      const enc = new TextEncoder().encode(entry)
      if (bytes.length + enc.length + 2 > FTP_MAX_DATA) {
        break
      }
      bytes.push(...enc, ...end)
    }

    return bytes
  }

  /**
   * ListDirectory: the entries of a directory from the offset (the number of entries to skip), as many as fit in a packet
   * (or `ftpListPage`), each ending in a NUL; EOF at and after the end; ENOENT (FailErrno) for a directory that is not
   * there.
   *
   * @param ask the request
   * @param withTime whether ListDirectoryWithTime
   */
  private ftpList(ask: FtpAsk, withTime: boolean): void {
    if (this.ftpRefusesList(withTime)) {
      this.ftpNack(ask, FtpNack.FAIL)

      return
    }
    const entries = this.fsEntries(fsClean(textOf(ask.req.data)), withTime)
    if (entries === null) {
      this.ftpNack(ask, FtpNack.FAIL_ERRNO, ENOENT)

      return
    }
    this.ftpListPageOf(ask, entries)
  }

  /**
   * Answers a listing with a page of `entries`. Hostile listings: `relist` gives the first page whatever the offset (a
   * page that repeats), `emptylist` an Ack with nothing in it and no end. An older server (mode `padlist`) fills the
   * rest of the packet with zeros: the data is the whole 239 bytes, and the entries are followed by empty ones.
   *
   * @param ask the request
   * @param entries the entries of the directory
   */
  private ftpListPageOf(ask: FtpAsk, entries: string[]): void {
    if (this.ftpMode === 'emptylist') {
      this.ftpAck(ask, new Uint8Array(0), ask.req.offset)

      return
    }
    const from = this.ftpMode === 'relist' ? 0 : ask.req.offset
    if (from >= entries.length) {
      this.ftpNack(ask, FtpNack.EOF)

      return
    }
    this.ftpAckPage(ask, this.ftpListBytes(entries, from))
  }

  /**
   * Answers a listing with the bytes of a page (padded with zeros to a full packet in mode `padlist`).
   *
   * @param ask the request
   * @param bytes the page
   */
  private ftpAckPage(ask: FtpAsk, bytes: number[]): void {
    const data = new Uint8Array(this.ftpMode === 'padlist' ? FTP_MAX_DATA : bytes.length)
    data.set(bytes)
    this.ftpAck(ask, data, ask.req.offset)
  }

  /**
   * CalcFileCRC32 of a file of the file system: the Ack carries the CRC-32 (see `Crc32`) of its bytes in 4 bytes. ENOENT
   * for a file that is not there; UNKNOWN_COMMAND in the mode `nocrc` (firmware without it); a wrong CRC in the mode
   * `badcrc`.
   *
   * @param ask the request
   */
  private ftpCrc(ask: FtpAsk): void {
    if (this.ftpMode === 'nocrc') {
      this.ftpNack(ask, FtpNack.UNKNOWN_COMMAND)

      return
    }
    if (this.ftpFailCrcs > 0) {
      this.ftpFailCrcs -= 1
      this.ftpNack(ask, FtpNack.FAIL)

      return
    }
    this.ftpCrcOf(ask, this.fsFiles.get(textOf(ask.req.data)))
  }

  /**
   * Answers CalcFileCRC32 with the CRC of `file` (ENOENT when there is none).
   *
   * @param ask the request
   * @param file the file
   */
  private ftpCrcOf(ask: FtpAsk, file: Uint8Array | undefined): void {
    if (file === undefined) {
      this.ftpNack(ask, FtpNack.FAIL_ERRNO, ENOENT)

      return
    }
    const c = new Crc32()
    c.update(file)
    const crc = this.ftpMode === 'badcrc' ? (c.crc ^ 1) >>> 0 : c.crc
    this.ftpAck(ask, le32(crc))
  }

  /**
   * Whether an open is refused (and answered): every open in modes `unsupported` (ENOENT) and `busy` (no session free),
   * a session that has a file open and was used in the last 3 s (`Fail`: one file per session), and a full vehicle with
   * no session idle for 3 s (a session nobody has used for 3 s may be taken over).
   *
   * @param ask the request
   * @returns true when it is refused
   */
  private ftpOpenRefused(ask: FtpAsk): boolean {
    const refusals = new Map<string, () => void>([
      ['unsupported', () => this.ftpNack(ask, FtpNack.FAIL_ERRNO, ENOENT)],
      ['busy', () => this.ftpNack(ask, FtpNack.NO_SESSIONS_AVAILABLE)],
    ])
    const refuse = refusals.get(this.ftpMode)
    if (refuse) {
      refuse()

      return true
    }

    return this.ftpSessionBusy(ask)
  }

  /**
   * Whether the session of an open is busy, or no session is free (and answers so); frees an idle session for it on a
   * full vehicle.
   *
   * @param ask the request
   * @returns true when it is refused
   */
  private ftpSessionBusy(ask: FtpAsk): boolean {
    const mine = this.ftpSessions.get(ask.req.session)
    if (inUse(mine)) {
      this.ftpNack(ask, FtpNack.FAIL)

      return true
    }
    if (this.ftpSessions.size < FTP_SESSIONS || mine !== undefined) {
      return false
    }

    return this.ftpNoneFree(ask)
  }

  /**
   * Whether a full vehicle has no session free (and answers so); frees the first idle one when it has.
   *
   * @param ask the request
   * @returns true when none is free
   */
  private ftpNoneFree(ask: FtpAsk): boolean {
    const now = Date.now()
    const idle = [...this.ftpSessions.values()].find(s => now - s.lastAt > FTP_IDLE_MS)
    if (idle === undefined) {
      this.ftpNack(ask, FtpNack.NO_SESSIONS_AVAILABLE)

      return true
    }
    this.ftpSessions.delete(idle.id)

    return false
  }

  /**
   * OpenFileRO of a file of the file system (its real size, and its bytes as they are) or of "@PARAM/param.pck" (with
   * the query `?start=N&count=C&withdefaults=1`, all optional): the Ack carries the file's size, which for the parameter
   * file is an estimate (12 bytes a parameter), as the vehicle's is. A path that is neither is ENOENT (FailErrno).
   *
   * @param ask the request
   */
  private ftpOpen(ask: FtpAsk): void {
    if (this.ftpOpenRefused(ask)) {
      return
    }
    const name = textOf(ask.req.data)
    const stored = this.fsFiles.get(name)
    if (stored !== undefined) {
      this.ftpSessions.set(ask.req.session, new FtpSession(ask.req.session, stored))
      this.ftpAck(ask, le32(stored.length))

      return
    }
    this.ftpOpenParams(ask, name)
  }

  /**
   * OpenFileRO of "@PARAM/param.pck"; ENOENT, as the vehicle's filesystem says it, for any other path, and EIO for a file
   * that cannot be made.
   *
   * @param ask the request
   * @param name the path asked for
   */
  private ftpOpenParams(ask: FtpAsk, name: string): void {
    const [path, query = ''] = name.split('?')
    if (path !== '@PARAM/param.pck') {
      this.ftpNack(ask, FtpNack.FAIL_ERRNO, ENOENT)

      return
    }
    const file = this.packedFileOrNull(query)
    if (file === null) {
      this.ftpNack(ask, FtpNack.FAIL_ERRNO, EIO)

      return
    }
    this.ftpSessions.set(ask.req.session, new FtpSession(ask.req.session, file))
    this.ftpAck(ask, le32(readCount(file) * 12))
  }

  /**
   * The packed parameter file for a query, or null when it cannot be made (a ParamPackError).
   *
   * @param query the query
   * @returns the file, or null
   */
  private packedFileOrNull(query: string): Uint8Array | null {
    try {
      return this.packedFile(query)
    } catch (error) {
      if (error instanceof ParamPackError) {
        return null
      }
      throw error
    }
  }

  /**
   * The session of a read, or null after a Nack: a session that is not open is `FileNotFound` (as on the vehicle), and a
   * size that is not the one the file was first read with is EINVAL (every read is, in mode `einval`). A size of 0 reads
   * nothing and fixes nothing.
   *
   * @param ask the request
   * @param size the size it reads
   * @returns the session, or null
   */
  private ftpSessionForRead(ask: FtpAsk, size: number): FtpSession | null {
    if (this.ftpMode === 'einval') {
      this.ftpNack(ask, FtpNack.FAIL_ERRNO, EINVAL)

      return null
    }
    const s = this.ftpSessions.get(ask.req.session)
    if (s === undefined) {
      this.ftpNack(ask, FtpNack.FILE_NOT_FOUND)

      return null
    }

    return this.ftpFixSize(ask, s, size) ? s : null
  }

  /**
   * Notes a read of the session: its time, and the size of its first read. The file's padding is computed from the first
   * read's size: any other size is refused (EINVAL), so that a client that changes it shows at once. (A read of 0 bytes
   * does not count as the first.)
   *
   * @param ask the request
   * @param s the session
   * @param size the size read (0: nothing)
   * @returns whether the size is the session's (false after the Nack)
   */
  private ftpFixSize(ask: FtpAsk, s: FtpSession, size: number): boolean {
    s.lastAt = Date.now()

    if (s.readSize === 0) {
      s.readSize = size
    }
    if (size === 0 || s.readSize === size) {
      return true
    }
    this.ftpNack(ask, FtpNack.FAIL_ERRNO, EINVAL)

    return false
  }

  /**
   * ReadFile: `size` bytes at `offset`. A size of 0 is a Nack EndOfFile (the vehicle reads nothing and says the file
   * ended). The chunk at `ftpDrop` is never sent.
   *
   * @param ask the request
   */
  private ftpRead(ask: FtpAsk): void {
    const { req } = ask
    const s = this.ftpSessionForRead(ask, req.size)
    if (s === null) {
      return
    }
    if (atEnd(req, s.file)) {
      this.ftpNack(ask, FtpNack.EOF)

      return
    }
    if (req.offset !== this.ftpDrop) {
      this.ftpAck(ask, slice(s.file, req.offset, req.size), req.offset)
    }
  }

  /**
   * BurstReadFile: Acks of `size` bytes (0: 239) from `offset`, up to 2000 packets, the last with burst_complete, and a
   * Nack EndOfFile where the file ends. A stalled burst (`ftpStallAfter`) stops with no end.
   *
   * @param ask the request
   */
  private ftpBurst(ask: FtpAsk): void {
    const size = ask.req.size === 0 ? FTP_MAX_DATA : ask.req.size
    const s = this.ftpSessionForRead(ask, size)
    if (s !== null) {
      this.ftpBursts += 1
      void this.burst(ask, s, size)
    }
  }

  /**
   * Whether a hostile burst goes on: until the mode is changed or the vehicle goes down.
   *
   * @param ask the request
   * @param mode the mode it started in
   * @returns true while it goes on
   */
  private hostileGoesOn(ask: FtpAsk, mode: string): boolean {
    return this.ftpMode === mode && !this.down && this.ftp && this.ftpSessions.has(ask.req.session)
  }

  /**
   * A hostile burst: the first chunk again and again (`repeat`), or chunks at ever higher offsets with no end
   * (`endless`), until the mode is changed or the vehicle goes down.
   *
   * @param ask the request
   * @param s the session
   * @param size the size of a chunk
   */
  private async hostileBurst(ask: FtpAsk, s: FtpSession, size: number): Promise<void> {
    const mode = this.ftpMode
    const chunk = slice(s.file, 0, size)
    const step = mode === 'repeat' ? 0 : size
    for (let n = 0; this.hostileGoesOn(ask, mode); n++) {
      this.ftpReply(ask, FtpOpcode.ACK, chunk, { seq: ask.req.seq + 1 + n, offset: n * step, remember: false })

      if ((n + 1) % 50 === 0) {
        // eslint-disable-next-line no-await-in-loop -- let the rest of the link breathe, one turn after the other
        await delay(0)
      }
    }
  }

  /**
   * Whether a burst has stalled (`ftpStallAfter`).
   *
   * @param sent how many packets it sent
   * @returns true when it has
   */
  private stalled(sent: number): boolean {
    return this.ftpStallAfter > 0 && sent >= this.ftpStallAfter
  }

  /**
   * Whether a burst goes on: fewer than 2000 packets sent, the vehicle up, with FTP, and not stalled.
   *
   * @param sent how many packets it sent
   * @returns true while it goes on
   */
  private burstGoesOn(sent: number): boolean {
    return sent < BURST_PACKETS && !this.down && this.ftp && !this.stalled(sent)
  }

  /**
   * Sends the next chunk of a burst (but the one at `ftpDrop`: a link or a card that cannot give that one piece).
   *
   * @param ask the request
   * @param file the file
   * @param b where the burst is
   * @param size the size of a chunk
   */
  private burstChunk(ask: FtpAsk, file: Uint8Array, b: BurstState, size: number): void {
    const chunk = slice(file, b.offset, size)
    b.sent += 1

    if (b.offset !== this.ftpDrop) {
      const burstComplete = b.sent === BURST_PACKETS
      this.ftpReply(ask, FtpOpcode.ACK, chunk, { seq: b.seq, offset: b.offset, burstComplete, remember: false })
    }
    b.offset += chunk.length
    b.seq += 1
  }

  /**
   * A burst.
   *
   * @param ask the request
   * @param s the session
   * @param size the size of a chunk
   */
  private async burst(ask: FtpAsk, s: FtpSession, size: number): Promise<void> {
    if (this.ftpMode === 'repeat' || this.ftpMode === 'endless') {
      await this.hostileBurst(ask, s, size)
    } else {
      await this.plainBurst(ask, s.file, size)
    }
  }

  /**
   * A burst as the vehicle sends it.
   *
   * @param ask the request
   * @param file the file
   * @param size the size of a chunk
   */
  private async plainBurst(ask: FtpAsk, file: Uint8Array, size: number): Promise<void> {
    const b: BurstState = { offset: ask.req.offset, seq: ask.req.seq + 1, sent: 0 }
    while (this.burstGoesOn(b.sent)) {
      if (b.offset >= file.length) {
        const eof = Uint8Array.from([FtpNack.EOF])
        this.ftpReply(ask, FtpOpcode.NACK, eof, { seq: b.seq, offset: b.offset, burstComplete: true, remember: false })

        return
      }
      this.burstChunk(ask, file, b, size)

      // Let the rest of the link breathe: a long burst is not one tick of the event loop.
      if (b.sent % 50 === 0) {
        // eslint-disable-next-line no-await-in-loop -- one turn of the event loop after the other
        await delay(0)
      }
    }
  }

  /**
   * The parameters of the packed parameter file for a query.
   *
   * @param q the query
   * @returns the parameters
   */
  private packedSlice(q: ParamQuery): PackedParam[] {
    const from = Math.min(q.start, this.params.length)
    const to = Math.min(from + q.count, this.params.length)

    return this.params.slice(from, to).map(p => {
      const packed: PackedParam = { name: p.id, value: p.value }
      if (q.withDefaults && p.firmwareDefault) {
        packed.firmwareDefault = p.firmwareDefault
      }

      return packed
    })
  }

  /**
   * The packed parameter file for a query (a ParamPackError when it cannot be made).
   *
   * @param query the query
   * @returns the file
   */
  packedFile(query: string): Uint8Array {
    if (this.ftpFile !== null) {
      return this.ftpFile
    }
    const q = parseQuery(query, this.params.length)
    const total = this.ftpMode === 'incomplete' ? this.params.length + 3 : this.params.length
    const file = encodeParamPack(this.packedSlice(q), total, q.withDefaults)
    if (this.ftpMode === 'corrupt') {
      file[0] = 0x00
    }

    return file
  }

  /**
   * A value written to a parameter as the vehicle keeps it: rounded for those in `rounding`.
   *
   * @param id the parameter
   * @param v the value
   * @returns the value kept
   */
  private rounded(id: string, v: TypedParamValue): TypedParamValue {
    return v.kind === 'Real' && this.rounding.includes(id) ? TypedParamValue.real(Math.round(v.value), v.type) : v
  }

  /**
   * The index of a parameter.
   *
   * @param id its name
   * @returns its index, -1 when there is none
   */
  private indexOf(id: string): number {
    return this.params.findIndex(p => p.id === id)
  }

  /**
   * Sends PARAM_VALUE of parameter `i` (nothing when its value can't be put on the wire).
   *
   * @param i the index
   */
  private send(i: number): void {
    const param = this.params[i]!
    const p = new ParamValue()
    p.paramId = param.id
    p.paramCount = this.params.length
    p.paramIndex = i
    p.paramType = param.value.type

    try {
      p.paramValue = encodeParam(param.value, ParamEncoding.CCast)
    } catch {
      return
    }
    this.say(p)
  }
}
