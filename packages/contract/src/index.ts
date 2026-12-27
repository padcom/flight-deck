// The contract between the UI and the backend: every request the UI may make, with its parameters and result, and every
// event the backend may send. Types only, so both sides agree at compile time. Bump CONTRACT_VERSION on any change that
// isn't backward compatible.
//
// Requests and events go over one MessagePort. The fast-moving values (attitude, position, the HUD's) also go over a second
// port, the frame path: whole frames of `@flight-deck/telemetry`'s layout, at most FRAME_HZ a second, which the UI reads in its
// requestAnimationFrame loops (docs/ELECTRON-UI.md, "Telemetry: two paths").
//
// A link may carry several vehicles: each is known by its system id. Requests that act on a vehicle act on the selected one
// (`vehicle.select`) unless they name one (`system`).
import type { WireItem } from '@flight-deck/mission'
import type { VehicleState } from '@flight-deck/vehicle'

export type { WireItem as MissionItem } from '@flight-deck/mission'

export type {
  AttitudeState, BatteryState, GpsState, HeartbeatState, HomeState, HudState, PositionState, RcState, VehicleState,
} from '@flight-deck/vehicle'

// ArduPilot's flight modes by vehicle: plain data (`@flight-deck/vehicle/modes` imports nothing), which the UI may have.
export { type ModeFamily, type ModeOption, modeFamilyOf, modeName, modeOptions } from '@flight-deck/vehicle/modes'

/** The version of this contract; the UI refuses a backend that speaks another one. */
export const CONTRACT_VERSION = 59

/** What the backend says about itself. */
export interface AppInfo {
  /** The product's name. */
  name: string
  /** The application's version. */
  version: string
  /** The contract version the backend speaks. */
  contract: number
  /** The operating system (Node's `process.platform`). */
  platform: string
  /** The processor architecture (Node's `process.arch`). */
  arch: string
}

/** A line the backend logs for the UI to show. */
export interface LogEntry {
  /** When it happened, in milliseconds since the epoch. */
  at: number
  /** How serious it is. */
  level: 'debug' | 'info' | 'warn' | 'error'
  /** What happened. */
  text: string
}

/**
 * Where the vehicle is reached: the simulator in the backend (`vehicles` simulated vehicles on one link, systems 1, 2, …;
 * one when not given), or a MAVLink stream. `udp` listens on a local port (`host`
 * is the local address, default every interface) and answers whoever sends first, as Mission Planner's UDP; `udpout` sends
 * first, to a vehicle at `host`:`port` that waits for a ground station (Mission Planner's UDPCl); `tcp` connects to `host`
 * :`port`; `serial` opens a serial port at a baud rate; `ble` is a Bluetooth LE device
 * the UI has connected to (it alone can): `id` is the connection's, and its bytes go by `ble.heard` and `ble.write`.
 */
export type LinkTarget
  = | { kind: 'sim', vehicles?: number }
    | { kind: 'udp', port: number, host?: string }
    | { kind: 'udpout', host: string, port: number }
    | { kind: 'tcp', host: string, port: number }
    | { kind: 'serial', path: string, baud: number }
    | { kind: 'replay', name: string }
    | { kind: 'ws', url: string }
    | { kind: 'ble', name: string, id: number }

/** A serial port of the computer the backend runs on. */
export interface SerialPortInfo {
  /** Where it is opened (`/dev/cu.usbmodem1101`, `/dev/ttyACM0`, `COM3`). */
  path: string
  /** Who made the device, as it says. */
  manufacturer?: string
  /** The USB vendor id (hexadecimal). */
  vendorId?: string
  /** The USB product id (hexadecimal). */
  productId?: string
  /** The device's serial number. */
  serialNumber?: string
}

/**
 * What came on a link no vehicle was heard on, for the user to see why: nothing at all; text (a flight controller's console
 * as it starts, or one stuck starting); bytes that are neither text nor MAVLink (a wrong baud rate, or another protocol); or
 * MAVLink from no vehicle (a ground station, a radio, another component).
 */
export interface LinkHeard {
  /** What it was. */
  kind: 'nothing' | 'text' | 'noise' | 'mavlink'
  /** How many bytes came. */
  bytes: number
  /** The last lines of the text (none but for `text`). */
  lines: string[]
}

/**
 * The link to the vehicle, as it is for the selected vehicle (`system`). `lost`: still open, but the vehicle hasn't been heard
 * for a while (`since`, ms since the epoch);
 * it is `connected` again at its next heartbeat. `failed` says why; `ended` when the connection was made and then ended by
 * itself (a cable pulled), rather than not made; `heard`, when no vehicle was heard, what came instead.
 */
export type LinkState
  = | { kind: 'disconnected' }
    | { kind: 'connecting', target: LinkTarget }
    | { kind: 'connected', target: LinkTarget, system: number }
    | { kind: 'lost', target: LinkTarget, system: number, since: number }
    | { kind: 'failed', target: LinkTarget, error: string, ended?: boolean, heard?: LinkHeard }

/** A serial port a tool opens, and its baud rate. */
export interface ToolPort {
  /** Where it is. */
  path: string
  /** Its baud rate. */
  baud: number
}

/** A SiK radio's settings to be written, by number. */
export type SikSettings = Record<string, number>

/** A setting of a SiK radio. */
export interface SikSetting {
  /** Its number; with a letter before it when that is not S. */
  id: number | string
  /** Its name. */
  name: string
  /** Its value. */
  value: number
  /** The least and the most it can be, when the radio says. */
  range?: [number, number]
  /** What it can be, when the radio says. */
  choices?: { value: number, label: string }[]
}

/** What a SiK radio says of itself. */
export interface SikSide {
  /** Its firmware and board. */
  version: string
  /** Its settings, as it lists them. */
  settings: SikSetting[]
  /** The key it encrypts with (hexadecimal), when it has one. */
  key?: string
}

/** The two radios: the one on the port, and the one it talks to (null out of reach); or why they could not be read. */
export type SikResult
  = | { ok: true, local: SikSide, remote: SikSide | null, signal: string }
    | Extract<ControlOutcome, { ok: false }>

/** Settings for the radio on a port, and for the one it talks to. */
export interface SikSave extends ToolPort {
  /** For the one on the port. */
  local: SikSettings
  /** For the one it talks to. */
  remote: SikSettings
}

/** A new firmware for the SiK radio on a port: that of a file (Intel HEX), or ArduPilot's for the radio. */
export interface SikUpdate extends ToolPort {
  /** The file. */
  image?: Uint8Array
}

/** A SiK radio's update: how far it is (0 to 1), and how it ended. */
export interface SikUpdateState {
  /** Whether it goes on, is done, or failed. */
  phase: 'writing' | 'done' | 'failed'
  /** How far it is. */
  done: number
  /** Why it failed, as a message key. */
  reasonKey?: string | undefined
  /** The reason's parameters. */
  reasonParams?: Record<string, string | number> | undefined
}

/** How well the SiK radios hear: what each hears of the other, and the noise around it (no unit; none: not asked yet). */
export interface SikSignal {
  /** Whether it is being asked. */
  on: boolean
  /** The signal here and at the far radio, then the noise here and there. */
  values?: [local: number, remote: number, localNoise: number, remoteNoise: number]
}

/** A row of one of the OSD's screens of parameters. */
export interface OsdSlot {
  /** Which row, from 1. */
  index: number
  /** Its parameter, or '' for none. */
  name: string
  /** How its values are shown (MAVLink's OSD_PARAM_CONFIG_TYPE). */
  type: number
  /** The least it can be set to. */
  min: number
  /** The most. */
  max: number
  /** How much it changes at a time. */
  increment: number
}

/** A row, and the screen it is on (5 or 6). */
export interface OsdSlotSet extends OsdSlot {
  /** The screen. */
  screen: number
}

/** Registers of a device on a bus of the vehicle's. */
export interface RegisterRead {
  /** The kind of bus. */
  kind: 'i2c' | 'spi'
  /** The device's name (on SPI). */
  name: string
  /** The bus, and the device's address there (on I2C). */
  bus: number
  /**
   *
   */
  address: number
  /** The first register, and how many. */
  register: number
  /**
   *
   */
  count: number
}

/** What they hold, or why that is not known. */
export type Registers = { ok: true, data: number[] } | Extract<ControlOutcome, { ok: false }>

/** The rows of a screen, or why they could not be read. */
export type OsdSlots = { ok: true, slots: OsdSlot[] } | Extract<ControlOutcome, { ok: false }>

/**
 * What a u-blox GPS is set up as to be a base: it finds out where it is (for so long at least, and until it knows to so many
 * metres), or is at a place already known (the height in metres above the ellipsoid).
 */
export type RtkBase
  = | { kind: 'survey', seconds: number, accuracy: number }
    | { kind: 'fixed', lat: number, lon: number, alt: number }

/** Whose GPS receiver a base is. */
export type RtkReceiver = 'ublox' | 'septentrio' | 'unicore'

/** A system of satellites. */
export type RtkSystem = 'gps' | 'glonass' | 'galileo' | 'beidou'

/** What a base tells of the satellites: of which systems, and whether in the shorter messages (RTCM's MSM4, not MSM7). */
export interface RtkMessages {
  /** The systems. */
  systems: readonly RtkSystem[]
  /** Whether they are the shorter ones. A Septentrio's and a Unicore's always are. */
  short: boolean
}

/**
 * Where RTK corrections come from. `base`: what the GPS is set up as first, `receiver`: whose it is (default: u-blox's), and
 * `setSpeed`: whether a u-blox is given the port's speed, whichever it has.
 * A UDP source without a host is whoever sends to the port of this computer's.
 * `sendPosition`: the caster is told where the vehicle is (some need it).
 */
export type RtkSource
  = | ({ kind: 'serial', base?: RtkBase, receiver?: RtkReceiver, setSpeed?: boolean, messages?: RtkMessages } & ToolPort)
    | { kind: 'tcp' | 'udp', host: string, port: number }
    | { kind: 'ntrip', host: string, port: number, mount: string, user: string, password: string, sendPosition: boolean }

/** How the RTK corrections go: `opening` also while a source that ended is waited for (why it ended is the reason). */
export interface RtkState {
  /** Where it is. */
  phase: 'off' | 'opening' | 'on' | 'failed'
  /** The bytes received. */
  bytes: number
  /** The messages too long to be sent. */
  dropped: number
  /** How many messages came, by RTCM kind. */
  messages: Record<string, number>
  /** When each last came (ms since 1970), by RTCM kind. */
  heard: Record<string, number>
  /** How many satellites the last of each was about, where it says so. */
  satellites: Record<string, number>
  /** Where the base says it is (the height in metres above the ellipsoid). */
  base?: { lat: number, lon: number, alt: number } | undefined
  /** How a u-blox base finds out where it is: for how long (s), to how many metres, whether it is done, and still at it. */
  survey?: { seconds: number, accuracy: number, valid: boolean, active: boolean } | undefined
  /** Why it failed or ended, as a message key. */
  reasonKey?: string | undefined
  /** The reason's parameters. */
  reasonParams?: Record<string, string | number>
}

/** The compass/motor calibration: what was measured, and the compensation it comes to. */
export interface CompassMotState {
  /** Where it is. */
  phase: 'idle' | 'starting' | 'running' | 'stopping' | 'done'
  /** The measurements: the throttle (%), the current (A) and the interference (% of the Earth's field). */
  samples: { throttle: number, current: number, interference: number }[]
  /** The compensation (x, y, z). */
  compensation: [number, number, number] | null
}

/** The terminal: the port it has open, or null. */
export interface TerminalState {
  /** The port. */
  path: string | null
}

/** An axis of an antenna tracker. */
export interface TrackerAxis {
  /** How far it turns (°). */
  range: number
  /** The pulses it takes for that (µs). */
  pulses: number
  /** The pulse at its centre (µs). */
  centre: number
  /** Where its centre points (°). */
  trim: number
  /** Whether it turns the other way. */
  reverse: boolean
  /** The greatest speed (0: as fast as it can; a Maestro's). */
  speed: number
  /** The greatest acceleration (0: none; a Maestro's). */
  accel: number
}

/** An antenna tracker on a serial port. */
export interface TrackerSetup extends ToolPort {
  /** Its kind. */
  kind: 'maestro' | 'ardutracker' | 'degrees'
  /** How it turns. */
  pan: TrackerAxis
  /** How it tilts. */
  tilt: TrackerAxis
  /** Where it stands (none: at home). */
  place?: { lat: number, lon: number }
}

/** The antenna tracker: whether it follows the vehicle, and where it points (°). */
export interface TrackerState {
  /** Whether it does. */
  on: boolean
  /** The azimuth. */
  pan: number | null
  /** The elevation. */
  tilt: number | null
  /** Whether it looks for where the radio hears best. */
  finding?: boolean
  /** Where the pan's centre was found to be (°), once it was. */
  found?: number
  /** Why it stopped, as a message key. */
  reasonKey?: string
  /** The reason's parameters. */
  reasonParams?: Record<string, string | number>
}

/** The settings of an ESP8266 WiFi bridge. */
export interface EspSettings {
  /** The name of its own network. */
  ssid: string
  /** Its password. */
  password: string
  /** Its channel. */
  channel: number
  /** The speed of its serial port. */
  baud: number
  /** 0: it makes a network of its own; 1: it joins another. */
  mode: number
  /** The network it joins. */
  stationSsid: string
  /** That one's password. */
  stationPassword: string
}

/** The settings of the bridge, or why they could not be read. */
export type EspResult = { ok: true, settings: EspSettings } | Extract<ControlOutcome, { ok: false }>

/** A DroneCAN node. */
export interface CanNode {
  /** Its number. */
  id: number
  /** Its name; empty until it said. */
  name: string
  /** How long it runs (s). */
  uptime: number
  /** How well it is: 0 well, 1 a warning, 2 an error, 3 a critical one. */
  health: number
  /** What it does: 0 works, 1 starts, 2 maintenance, 3 takes a firmware, 7 is off. */
  mode: number
  /** The version of its firmware. */
  software: string
  /** The version of the node itself. */
  hardware: string
}

/** The nodes of a CAN bus. */
export interface CanState {
  /** The bus that is followed, or null for none. */
  bus: number | null
  /** The nodes. */
  nodes: readonly CanNode[]
  /** The node whose firmware is replaced, and how much of it is there (0 to 1). */
  update?: { node: number, done: number } | undefined
  /** The port of this computer's where other programs find the bus. */
  shared?: number | undefined
}

/** A message on the CAN bus: who says it, how often, and what it says. */
export interface CanMessage {
  /** The node. */
  source: number
  /** The message's number. */
  id: number
  /** Its name, or its number. */
  name: string
  /** How many came. */
  count: number
  /** How many a second. */
  rate: number
  /** What the last says: names and texts (the bytes, without a name, when they are not understood). */
  fields: [string, string][]
}

/** Words a DroneCAN node logs. */
export interface CanLog {
  /** The node. */
  node: number
  /** How bad it is: 0 not at all, 1 to be known, 2 a warning, 3 an error. */
  level: number
  /** The part of the node that says it. */
  source: string
  /** The words. */
  text: string
}

/** A parameter of a DroneCAN node. */
export interface CanParam {
  /** Its name. */
  name: string
  /** What kind its value is. */
  kind: 'none' | 'int' | 'real' | 'bool' | 'text'
  /** The value (of a bool 0 or 1). */
  value: number | string
}

/** A node's parameters, or why they could not be read. */
export type CanParamsResult = { ok: true, params: CanParam[] } | Extract<ControlOutcome, { ok: false }>

/** A file or directory on the vehicle. */
export interface FtpEntryInfo {
  /** Its name. */
  name: string
  /** Whether it is a directory. */
  directory: boolean
  /** Its size (bytes). */
  size: number
  /** When it was changed (seconds since 1970), or null when the vehicle does not say. */
  time: number | null
}

/** A directory's entries, or why not. */
export type FtpList = { ok: true, entries: FtpEntryInfo[] } | Extract<ControlOutcome, { ok: false }>

/** A file's checksum (CRC-32, as the vehicle works it out), or why there is none. */
export type FtpSum = { ok: true, sum: number } | Extract<ControlOutcome, { ok: false }>

/** What a file holds, or why not. */
export type FtpData = { ok: true, data: Uint8Array } | Extract<ControlOutcome, { ok: false }>

/** How far the transfer of a file is. */
export interface FtpProgress {
  /** The file. */
  path: string
  /** The bytes so far. */
  bytes: number
  /** The bytes in all, as far as it is known. */
  total: number
}

/** The update of a CubeID. */
export interface CubeIdState {
  /** Where it is. */
  phase: 'idle' | 'download' | 'wait' | 'write' | 'done' | 'failed'
  /** How much of the firmware is written (0 to 1). */
  progress: number
  /** Why it failed, as a message key. */
  reasonKey?: string
}

/** Whether a PX4Flow sends pictures. */
export interface FlowState {
  /** Whether it does. */
  on: boolean
}

/** A picture of a PX4Flow: grey, a byte a point. */
export interface FlowImage {
  /** Its width. */
  width: number
  /** Its height. */
  height: number
  /** Its points, row by row (base64). */
  pixels: string
}

/** A Bluetooth module's settings. */
export interface BluetoothSetup {
  /** The port it is on. */
  path: string
  /** Its new name. */
  name: string
  /** Its new PIN. */
  pin: string
  /** Its new baud rate. */
  moduleBaud: number
}

/** A message from the vehicle (STATUSTEXT), whole. */
export interface VehicleMessage {
  /** The system id of who sent it. */
  system: number
  /** When it arrived, in milliseconds since the epoch. */
  at: number
  /** MAV_SEVERITY: 0 emergency … 7 debug. */
  severity: number
  /** The text. */
  text: string
}

/** Names the vehicle a request acts on: the selected one when `system` is left out. */
export interface VehicleTarget {
  /** The vehicle's system id. */
  system?: number
}

/** A vehicle heard on the link. */
export interface VehicleInfo {
  /** Its system id. */
  system: number
  /** MAV_TYPE, from its heartbeat. */
  type: number
  /** Whether it hasn't been heard for a while (it may come back). */
  lost: boolean
}

/** The vehicles heard on the link, in the order they were first heard, and the one requests act on. */
export interface VehicleList {
  /** The selected vehicle's system id, or null without a vehicle. */
  selected: number | null
  /** The vehicles. */
  vehicles: VehicleInfo[]
}

/** A vehicle's state, whole, with whose it is. */
export interface VehicleUpdate {
  /** The vehicle's system id. */
  system: number
  /** Its state. */
  state: VehicleState
}

/** How a request to the vehicle ended: done, or why not (a message key of the UI, with its parameters). */
export type ControlOutcome
  = | { ok: true }
    | { ok: false, reasonKey: string, reasonParams?: Record<string, string | number> }

/** One parameter of the vehicle. */
export interface ParamEntry {
  /** Its name (`ARMING_CHECK`). */
  name: string
  /** Its value (a whole number for the integer types). */
  value: number
  /** MAV_PARAM_TYPE. */
  type: number
}

/** A parameter's firmware default. */
export interface ParamDefault {
  /** The parameter's name. */
  name: string
  /** Its default value. */
  value: number
}

/**
 * How the parameters come: `ftp`, the vehicle's parameter file by MAVLink FTP (fast; `received` and `total` count bytes),
 * or `list`, one PARAM_VALUE at a time (they count parameters). Null while it isn't known yet.
 */
export type ParamsMethod = 'ftp' | 'list'

/**
 * Why the list was used instead of the file: `unsupported` (the vehicle has no file transfer, or no parameter file),
 * `timeout` (it didn't answer, or was busy), `protocol` (its answers made no sense), `incomplete` (the file lacked
 * parameters), `disabled` (the list was asked for).
 */
export type ParamsFallback = 'unsupported' | 'timeout' | 'protocol' | 'incomplete' | 'disabled'

/** The vehicle's parameter list. */
export type ParamsState
  = | { kind: 'none' }
    | { kind: 'downloading', received: number, total: number, method: ParamsMethod | null }
    | { kind: 'ready', count: number, complete: boolean, source: ParamsMethod, fallback?: ParamsFallback }
    | { kind: 'failed', error: string }

/** How setting a parameter ended: the value the vehicle reports after it, or why not. */
export type ParamSetOutcome
  = | { ok: true, value: number }
    | { ok: false, reasonKey: string, reasonParams?: Record<string, string | number> }

/**
 * ArduPilot's parameter definitions for the connected vehicle, as their text (the UI reads them with param-metadata's
 * `parseMetadata`): those of its exact firmware version (`versioned`, ArduPilot's apm.pdef.xml), else the latest for its kind
 * (`latest`, apm.pdef.json), or a copy kept in the user's cache folder (`cache`). `version` is the firmware version they are
 * for, null for the latest. None: why not, as a message key of the UI.
 */
export type MetadataResult
  = | { kind: 'ready', source: 'versioned' | 'latest' | 'cache', version: string | null, text: string, format: 'xml' | 'json' }
    | { kind: 'none', reasonKey: string }

/** A kind of vehicle ArduPilot has parameter definitions for. */
export type DefinitionsVehicle = 'copter' | 'plane' | 'rover' | 'sub' | 'tracker' | 'blimp'

/** Where the accelerometer calibration is (the full one, six positions, the vehicle asking for each). */
export interface AccelCalState {
  /**
   * `idle`: none runs; `starting`: the vehicle was asked to start (it calibrates its gyroscopes first, the vehicle still);
   * `place`: it asks for the vehicle in `position`; `confirming`: it was told the vehicle is there, its answer awaited;
   * `sampling`: it took the position and samples (the next request comes); `success` and `failed`: the end.
   */
  phase: 'idle' | 'starting' | 'place' | 'confirming' | 'sampling' | 'success' | 'failed'
  /** The position asked for: 1 level, 2 on its left side, 3 right side, 4 nose down, 5 nose up, 6 on its back; null: none. */
  position: number | null
  /** The positions the vehicle took, in order. */
  done: number[]
  /** Why it failed: a message key of the UI. */
  reasonKey?: string
  /** The parameters of that message. */
  reasonParams?: Record<string, string | number>
}

/** What the vehicle reported for one compass at the end of its calibration (MAG_CAL_REPORT). */
export interface CompassCalReport {
  /** Whether it succeeded. */
  ok: boolean
  /** The calibrator's state: `SUCCESS`, or why not (`FAILED_RADIUS` …). */
  status: string
  /** The RMS residuals, in milligauss: lower is better. */
  fitness: number
  /** The offsets found (x, y, z). */
  offsets: number[]
  /** The diagonals of the soft-iron matrix (x, y, z). */
  diagonals: number[]
  /** Its off-diagonals (x, y, z). */
  offDiagonals: number[]
  /** The field radius correction factor. */
  scaleFactor: number
  /** The orientation before (ROTATION number). */
  oldOrientation: number
  /** The orientation found (kept by an accept when the vehicle's COMPASS_AUTO_ROT says so). */
  newOrientation: number
  /** Whether the vehicle kept the result by itself. */
  autosaved: boolean
}

/** One compass in a calibration. */
export interface CompassCalCompass {
  /** The compass (0 for the first). */
  id: number
  /** The calibrator's state (`RUNNING_STEP_ONE` …). */
  status: string
  /** How far it is (%). */
  pct: number
  /** Its report, once it is done. */
  report: CompassCalReport | null
}

/** Where the onboard compass calibration is. */
export interface CompassCalState {
  /**
   * `idle`: none runs; `running`: the vehicle calibrates while it is turned round; `reported`: every compass reported (accept
   * or cancel); `accepted`: the result is kept (the vehicle uses it after a reboot); `failed`: it ended without reports.
   */
  phase: 'idle' | 'running' | 'reported' | 'accepted' | 'failed'
  /** The compasses that calibrate, by id. */
  compasses: CompassCalCompass[]
  /** Why it failed: a message key of the UI. */
  reasonKey?: string
  /** The parameters of that message. */
  reasonParams?: Record<string, string | number>
}

/** What is kept on a vehicle as a list of mission items: its mission, its fences, its rally points. */
export type MissionKind = 'mission' | 'fence' | 'rally'

/** How far a mission's read or write is. */
export interface MissionProgress {
  /** The vehicle's system id. */
  system: number
  /** What is under way: `verify` is the read after a write. */
  stage: 'read' | 'write' | 'verify'
  /** How many items went over. */
  done: number
  /** How many there are. */
  total: number
}

/** How reading the vehicle's mission ended: its items (without home, the vehicle's item 0), or why not. */
export type MissionReadOutcome
  = | { ok: true, items: WireItem[] }
    | { ok: false, reasonKey: string, reasonParams?: Record<string, string | number> }

/** A kind of vehicle there is firmware for. */
export type FirmwareVehicle = 'Copter' | 'Heli' | 'Plane' | 'Rover' | 'Sub' | 'AntennaTracker' | 'Blimp' | 'AP_Periph'

/** A board there is firmware for. */
export interface FirmwareBoard {
  /** Its name (`CubeOrange`). */
  platform: string
  /** The kinds of vehicle there is firmware for it. */
  vehicles: FirmwareVehicle[]
}

/** What there is firmware for, or why that is not known. */
export type FirmwareCatalog
  = | {
    ok: true
    /** The boards, by name. */
    boards: FirmwareBoard[]
    /** The boards that fit the one that is connected or plugged in; none when it is not known. */
    likely: string[]
    /** The board it is for certain (the only one that fits, or the one the vehicle names), or null. */
    sure: string | null
  }
  | { ok: false, reasonKey: string, reasonParams?: Record<string, string | number> }

/** A version of the firmware for a board. */
export interface FirmwareRelease {
  /** How finished it is. */
  channel: 'stable' | 'beta' | 'dev'
  /** The version (`4.6.3`). */
  version: string
  /** Whether it is the current official one. */
  official: boolean
  /** Where it is: what `firmware.flash` takes. */
  url: string
}

/** A firmware to write: one the server has (its `url`), or the text of an .apj file. */
export type FirmwareChoice = { url: string } | { file: string }

/** Where the writing of a firmware is. */
export interface FirmwareState {
  /**
   * `idle`: none runs; `download`: the firmware is fetched; `reboot`: the vehicle is sent to its bootloader; `wait`: the board's
   * bootloader is waited for (plug it in); `erase`, `write`, `verify`; `done` and `failed`: the end.
   */
  phase: 'idle' | 'download' | 'reboot' | 'wait' | 'erase' | 'write' | 'verify' | 'done' | 'failed'
  /** How much is written (0 to 1). */
  progress: number
  /** Whether the board's firmware was erased and is not whole again: it needs one written. */
  erased: boolean
  /** Why it failed: a message key of the UI. */
  reasonKey?: string
  /** The parameters of that message. */
  reasonParams?: Record<string, string | number>
}

/** Something in a log, and when (seconds from its beginning). */
export interface LogStamp {
  /** When. */
  time: number
  /** What. */
  text: string
}

/** A table of a log: the messages of a kind. */
export interface LogTableInfo {
  /** Its name: `ATT`, or `IMU[1]` for the second of several. */
  name: string
  /** How many messages. */
  count: number
  /** Their fields. */
  fields: { name: string, unit: string, text: boolean }[]
}

/** Something a log shows that can be looked at, and how it stands. */
export interface LogFinding {
  /** What. */
  id: 'vibration' | 'clipping' | 'compass' | 'satellites' | 'hdop' | 'ekf' | 'power' | 'errors' | 'ended' | 'notNumbers'
    | 'motors' | 'accelerometers' | 'loops' | 'lean' | 'thrust' | 'boardVoltage' | 'servoVoltage'
    | 'rangefinderMissing' | 'rangefinderSilent' | 'rangefinderGround'
  /** How it stands. */
  standing: 'good' | 'warning' | 'bad'
  /** The number it stands by. */
  value: number
}

/** A compass's calibration, worked out from a log. */
export interface LogCompassFit {
  /** Which compass, from 1. */
  compass: number
  /** How far its measurements are from the Earth's field as it was calibrated (gauss). */
  before: number
  /** And as it would be. */
  after: number
  /** The share of all directions the field was seen from. */
  covered: number
  /** The parameters, as they would be. */
  params: { name: string, value: number }[]
}

/** The log that is open. */
export interface OpenLog {
  /** The file's name. */
  name: string
  /** How long it is (s). */
  seconds: number
  /** When it begins (seconds since 1970), or null when it does not say. */
  beginsAt: number | null
  /** How many bytes of it could not be read. */
  skipped: number
  /** Its tables, by name. */
  tables: LogTableInfo[]
  /** The modes flown, and when each began. */
  modes: LogStamp[]
  /** The errors (each of a subsystem) and the events (of none) the vehicle noted. */
  notes: { time: number, subsystem: number | null, code: number }[]
  /** What the vehicle said. */
  texts: LogStamp[]
  /** The vehicle's parameters. */
  params: { name: string, value: number }[]
  /** Where it flew. */
  track: { time: number, lat: number, lon: number, alt: number }[]
  /** Where each of its sensors and estimates had the vehicle, by the table they are of. */
  tracks: { name: string, places: OpenLog['track'] }[]
  /** What it shows that can be looked at. */
  findings: LogFinding[]
  /** The compasses' calibrations, worked out from it. */
  compasses: LogCompassFit[]
}

/** Where a picture was taken, by a log: metres above the sea, and how the camera was turned (degrees) when the log says that. */
export interface LogPlace {
  /** Degrees. */
  lat: number
  /** Degrees. */
  lon: number
  /** Metres above the sea. */
  alt: number
  /** How it was turned. */
  attitude: { roll: number, pitch: number, yaw: number } | null
}

/** The kinds of files a whole log can be saved as. */
export type LogFormat = 'kml' | 'gpx' | 'matlab' | 'waypoints' | 'all' | 'text'

/** What is saved of a log: all of it, a table as CSV, or tables as one wide CSV. */
export type LogExport = { to: LogFormat } | { to: 'csv', table: string } | { to: 'wide', tables: readonly string[] }

/** The table that stands for all of them, in the order the messages came. */
export const ALL_TABLES = '*'

/** The log opened, or why not. */
export type LogOpened = { ok: true, log: OpenLog } | Extract<ControlOutcome, { ok: false }>

/** A graph of a log, or why there is none. */
export type LogGraph = { ok: true, time: Float64Array, values: Float64Array } | Extract<ControlOutcome, { ok: false }>

/** A log on the vehicle. */
export interface VehicleLog {
  /** Its number. */
  id: number
  /** How many bytes. */
  size: number
  /** When it was made (seconds since 1970; 0 when it does not say). */
  time: number
}

/** The logs on the vehicle, or why they could not be listed. */
export type VehicleLogList = { ok: true, logs: VehicleLog[] } | Extract<ControlOutcome, { ok: false }>

/** Where other aircraft are heard of besides the vehicle. */
export interface TrafficSource {
  /** A receiver's `host:port` (BaseStation's format), or the address of a service (`https://…`); '' for none. */
  address: string
  /** Whether the vehicle is told of them. */
  send: boolean
}

/** A picture the vehicle has taken. */
export interface Shot {
  /** Its number. */
  index: number
  /** Where (°). */
  lat: number
  /** Where (°). */
  lon: number
  /** How high over home (m). */
  alt: number
  /** Which way the camera was turned (°). */
  roll: number
  /** Which way it looked: 0 straight down (°). */
  pitch: number
  /** Which way its top was (°). */
  yaw: number
}

/** Another aircraft, as an ADS-B receiver hears it: the vehicle's, or one on the network. */
export interface Aircraft {
  /** Its ICAO address. */
  icao: number
  /** What it calls itself ('' when it doesn't). */
  callsign: string
  /** Its latitude (°). */
  lat: number
  /** Its longitude (°). */
  lon: number
  /** How high it is (m above the sea). */
  alt: number
  /** Where it heads (°). */
  heading: number
  /** How fast (m/s). */
  speed: number
  /** How fast it climbs (m/s). */
  climb: number
  /** Its squawk, four digits ('' when it has none). */
  squawk: string
  /** How near to a collision the vehicle says it is (MAV_COLLISION_THREAT_LEVEL: 0 not, 1 low, 2 high). */
  threat: number
  /** Whether the vehicle hears it (else the network does). */
  own: boolean
  /** What it is, when it is no aircraft: a ship (AIS), or an obstacle the vehicle knows of. */
  kind?: 'ship' | 'obstacle'
}

/** An airport. */
export interface Airport {
  /** Its name. */
  name: string
  /** Its latitude (°). */
  lat: number
  /** Its longitude (°). */
  lon: number
  /** How large it is: 3 large, 2 of medium size, 1 small, 0 for helicopters. */
  rank: number
}

/** A part of the earth (°). */
export interface EarthBox {
  /** Its southern edge. */
  south: number
  /** Its northern edge. */
  north: number
  /** Its western edge. */
  west: number
  /** Its eastern edge. */
  east: number
}

/** A file of the ground's heights, for the card of a vehicle: what is in it, and where; there is nothing in between. */
export interface TerrainFile {
  /** Its name. */
  name: string
  /** Its parts: where each begins, and its bytes. */
  pieces: { at: number, data: Uint8Array }[]
}

/** An ArduPilot that flies in a simulation on this computer (SITL). */
export interface SitlSetup {
  /** The program. */
  program: string
  /** The frame (`quad`, `plane`, `rover`…). */
  model: string
  /** Where it begins (°). */
  lat: number
  /** Where it begins (°). */
  lon: number
  /** How high (m above the sea). */
  alt: number
  /** How fast time passes. */
  speedup: number
  /** A file of parameters it begins with ('' none). */
  defaults: string
}

/** How it goes: whether it runs, and what it said last. */
export interface SitlState {
  /** Whether it runs. */
  running: boolean
  /** Its last lines. */
  lines: string[]
}

/** A kind of vehicle a mission is rehearsed with. */
export type RehearsalKind = 'copter' | 'plane' | 'quadplane' | 'rover' | 'sub'

/** A mission that is to be flown in ArduPilot's simulator. */
export interface RehearsalSetup {
  /** One of the simulator's programs (that of the kind is looked for next to it). */
  program: string
  /** The vehicle. */
  kind: RehearsalKind
  /** Where it begins (degrees, and m above the sea). */
  home: { lat: number, lon: number, alt: number }
  /** The wind: where from (degrees) and how fast (m/s). */
  wind: { from: number, speed: number }
  /** How long it may take (s). */
  most: number
  /** The vehicle's parameters (those that say how it flies a mission are taken). */
  params: readonly Pick<ParamEntry, 'name' | 'value'>[]
  /** The mission. */
  mission: WireItem[]
  /** The fences. */
  fence: WireItem[]
  /** The rally points. */
  rally: WireItem[]
}

/** Where a vehicle was in a rehearsal. */
export interface RehearsalPoint {
  /** When (s since it was armed, by its own clock). */
  t: number
  /** Degrees. */
  lat: number
  /** Degrees. */
  lon: number
  /** Metres above home. */
  alt: number
  /** Metres above the sea. */
  sea: number
  /** The item of the mission it flew to. */
  wp: number
  /** Its mode. */
  mode: string
}

/** How a rehearsal goes; with what is new since it was last said. */
export interface RehearsalState {
  /** How far it is. */
  stage: 'idle' | 'starting' | 'writing' | 'flying' | 'done' | 'stopped' | 'failed'
  /** How it was done: it landed, it was in the air still with nothing more to do, or it took too long. */
  end?: 'landed' | 'still' | 'long'
  /** How long it took, when it was done (s). */
  time?: number
  /** Why it failed. */
  reasonKey?: string
  /** What fills that in. */
  reasonParams?: Record<string, string | number>
  /** Where the vehicle was. */
  points: RehearsalPoint[]
  /** What it warned of. */
  said: string[]
}

/** How strong each frequency is in a series of values, or why that is not known. */
export type LogSpectrum = { ok: true, hz: Float64Array, values: Float64Array } | Extract<ControlOutcome, { ok: false }>

/** How strong each frequency is in a series of values, from time to time, or why that is not known. */
export type LogSpectrogram
  = | {
    ok: true
    /** When it begins and ends (s). */
    from: number
    to: number
    /** The greatest frequency (Hz). */
    most: number
    /** How many times and frequencies there are. */
    columns: number
    rows: number
    /** How strong each is: the frequencies of the first time, from 0 Hz up, then those of the next. */
    values: Float32Array
  }
  | Extract<ControlOutcome, { ok: false }>

/** A kind of message heard on the link. */
export interface HeardMessage {
  /** The system and the component it comes from. */
  system: number
  /** The component. */
  component: number
  /** Whether it is one Flight Deck sends. */
  sent: boolean
  /** Its number. */
  id: number
  /** Its name. */
  name: string
  /** How many were heard. */
  count: number
  /** How many come a second. */
  hz: number
  /** How many bytes come a second. */
  bytes: number
  /** The last one: its fields' names, values and units. */
  fields: [name: string, value: string, unit: string][]
}

/** What is sent on: the link itself, or where the vehicle is (as a GPS, or for ATAK). */
export type OutputKind = 'mavlink' | 'nmea' | 'cot'

/** What can be said as a GPS. */
export const NMEA_SENTENCES = ['GGA', 'RMC', 'GLL', 'HDG', 'VTG', 'HOM', 'RPY'] as const

/** A sentence of a GPS. */
export type NmeaSentence = typeof NMEA_SENTENCES[number]

/** What is said as a GPS. */
export interface NmeaSetup {
  /** The sentences. */
  sentences: readonly NmeaSentence[]
  /** How often (times a second). */
  hz: number
}

/** How a vehicle is said for ATAK (Cursor on Target). */
export interface CotSetup {
  /** What it is called ('': by its number). */
  callsign: string
  /** What it is, as a Cursor on Target type (a-f-A-M-H-Q: a friendly military helicopter drone). */
  type: string
  /** How often it is said (s). */
  seconds: number
}

/** The ways of a link that something can be sent on by. */
type OutputLink = 'udp' | 'udpout' | 'tcp' | 'serial'

/** Where it is sent: as a link, or to all who connect to a port of this computer's. */
export type OutputTarget = Extract<LinkTarget, Record<'kind', OutputLink>> | Record<'kind', 'tcpserver'> & Record<'port', number>

/** Something that is sent on. */
export interface Output {
  /** Its number. */
  id: number
  /** What is sent. */
  what: OutputKind
  /** Where to. */
  target: OutputTarget
  /** Whether what comes back is sent to the vehicle (the link itself only). */
  control: boolean
  /** How many bytes were sent. */
  sent: number
  /** Why nothing is sent now (it is tried again), or null. */
  error: string | null
}

/** What a transponder sends: nothing, who it is, or its altitude too; and who it is for a while, to be found on the radar. */
export const TRANSPONDER_MODES = ['standby', 'on', 'altitude', 'ident'] as const

/** What a transponder is told. */
export interface TransponderSetup {
  /** What it sends. */
  mode: typeof TRANSPONDER_MODES[number]
  /** Its code (four digits, 0 to 7). */
  squawk: string
  /** The flight's name. */
  flight: string
}

/** How a transponder is. */
export interface TransponderState {
  /** Its code. */
  squawk: string
  /** The flight's name. */
  flight: string
  /** What it sends, of A, C, S and ES. */
  modes: readonly string[]
  /** Whether it says who it is, to be found on the radar. */
  ident: boolean
  /** Whether it takes the vehicle to be on the ground. */
  ground: boolean
  /** How sure it is of its place (NIC and NACp). */
  integrity: number
  /** How exact that is. */
  accuracy: number
  /** What is wrong: message keys. */
  faults: readonly string[]
}

/** A component of the vehicle's, other than its autopilot. */
export interface Component {
  /** Its id. */
  id: number
  /** What MAVLink calls that. */
  name: string
}

/** The parameters of a component. */
export interface ComponentParams {
  /** Its id. */
  component: number
  /** How far they are read. */
  state: ParamsState
  /** Those known. */
  params: ParamEntry[]
}

/** What a vehicle's Remote ID transmitter is told, as MAVLink's OPEN_DRONE_ID messages number it. */
export interface RemoteIdSetup {
  /** What kind of id the vehicle has (MAV_ODID_ID_TYPE). */
  idType: number
  /** The id. */
  id: string
  /** What kind of aircraft it is (MAV_ODID_UA_TYPE). */
  uaType: number
  /** The operator's id. */
  operatorId: string
  /** What the flight is for. */
  description: string
  /** Its EU category (0: not declared) and class (0: not declared). */
  euCategory: number
  /**
   *
   */
  euClass: number
  /** Where the operator is: a GPS of this computer's, or a place (the height in metres above the ellipsoid; null: not known). */
  operator: { kind: 'gps' } & ToolPort | { kind: 'fixed', lat: number, lon: number, alt: number | null }
}

/** The vehicle's Remote ID. */
export interface RemoteIdState {
  /** Whether the transmitter is told what it is to send. */
  on: boolean
  /** Where the operator is, or null while that is not known. */
  place: { lat: number, lon: number } | null
  /** What the transmitter says of arming (the error '' when it may be armed), or null while it says nothing. */
  arm: { good: boolean, error: string } | null
  /** Whether an emergency is declared. */
  emergency: boolean
}

/** Something a sensor sees around the vehicle. */
export interface ProximityReading {
  /** Which way: degrees clockwise from the nose, up or down. */
  way: number | 'up' | 'down'
  /** How wide it sees (°). */
  width: number
  /** How far it is (m). */
  distance: number
  /** Whether it is of a scan all around. */
  scan: boolean
}

/** A passthrough to one of the vehicle's serial ports. */
export interface PassthroughSetup {
  /** The vehicle's port (SERIAL_CONTROL_DEV). */
  device: number
  /** Its speed (0: as it is). */
  baud: number
  /** The TCP port of this computer's. */
  port: number
}

/** How it goes. */
export interface PassthroughState {
  /** Whether it runs. */
  on: boolean
  /** How many bytes went to the vehicle. */
  toVehicle: number
  /** How many came. */
  fromVehicle: number
}

/** A base that moves: this computer's GPS, and the vehicle's rally point. */
export interface MovingBaseSetup extends ToolPort {
  /** Whether the vehicle's rally points are replaced by where it is. */
  rally: boolean
  /** How high above home the rally point is (m). */
  alt: number
}

/** How it goes. */
export interface MovingBaseState {
  /** Whether it runs. */
  on: boolean
  /** Where the base is, or null when it doesn't know. */
  place: { lat: number, lon: number } | null
  /** Whether the rally point was moved the last time; null when it was not tried. */
  rally: ControlOutcome | null
}

/** The vehicle that follows this computer's GPS. */
export interface FollowState {
  /** Whether it is told to. */
  on: boolean
  /** Where the GPS is, or null when it doesn't know. */
  place: { lat: number, lon: number } | null
  /** Why the vehicle is not told now (a message key), or null. */
  waiting: string | null
}

/** A tile of a map, or why there is none (a code of the map's: `NOT_FOUND`, `OFFLINE_MISS`, `UNAVAILABLE`…). */
export type TileResult = { ok: true, data: Uint8Array, type: string } | { ok: false, code: string }

/** A recording that is played. */
export interface ReplayState {
  /** Its name. */
  name: string
  /** Where it is (s from its beginning). */
  position: number
  /** How long it is (s). */
  duration: number
  /** How fast it plays (1: as it was; 0: it is paused). */
  speed: number
}

/** A recording of a link, on this computer. */
export interface Recording {
  /** The file's name. */
  name: string
  /** How many bytes. */
  size: number
  /** When it was last written (ms since 1970). */
  time: number
  /** How long it is (s); null when that is not known without reading all of it. */
  seconds: number | null
  /** The vehicle's MAV_TYPE; null when that is not known either. */
  vehicle: number | null
}

/** What the fields of a log mean, by the table. */
export type LogWords = Record<string, { /**
                                         *
                                         */
  about: string /**
                 *
                 */
  fields: Record<string, string>
}>

/** How far the download of a log is. */
export interface LogProgress {
  /** The log. */
  id: number
  /** The bytes so far. */
  bytes: number
  /** The bytes in all. */
  size: number
}

/** Something to be done by the vehicle. Each is sent to it once. */
export type VehicleAction
  /** Starts the mission (in AUTO). */
  = | { do: 'missionStart' }
    /** Goes on with the mission from an item; `restart` runs a finished mission again. */
    | { do: 'missionCurrent', seq: number, restart: boolean }
    /** Pauses, or goes on (in AUTO and GUIDED). */
    | { do: 'pause' | 'continue' }
    /** Flies to a place, at metres above home (in GUIDED). */
    | { do: 'goto', lat: number, lon: number, alt: number }
    /** Flies at another speed (m/s), over the ground or through the air. */
    | { do: 'speed', speed: number, air?: boolean }
    /** Makes home of where the vehicle is. */
    | { do: 'homeHere' }
    /** Makes home of a place, at metres above the sea. */
    | { do: 'home', lat: number, lon: number, alt: number }
    /** Points at a place, at metres above home. */
    | { do: 'look', lat: number, lon: number, alt: number }
    /** Points at nothing any more. */
    | { do: 'lookAhead' }
    /** Points the gimbal (degrees; pitch below the horizon is negative); `lock` holds its yaw from north, without a roll. */
    | { do: 'gimbal', pitch: number, yaw: number, roll?: number, lock?: boolean }
    /** Tells the vehicle where it is, when it has no GPS: the EKF's origin (the height in metres above the sea). */
    | { do: 'origin', lat: number, lon: number, alt: number }
    /** Takes a picture. */
    | { do: 'picture' }
    /** Sets a servo output (µs). */
    | { do: 'servo', channel: number, pulse: number }
    /** Switches a relay (from 0). */
    | { do: 'relay', relay: number, on: boolean }
    /** Calibrates the gyroscopes, or the barometer, on the ground; refused while armed. */
    | { do: 'calibrate', what: 'gyro' | 'baro' }
    /** Calibrates the compasses from the heading the vehicle has now (degrees from true north); refused while armed. */
    | { do: 'compassFromHeading', heading: number }
    /** Takes the accelerometers', or the compasses', calibration as it is for a good one; refused while armed. */
    | { do: 'trustCalibration', what: 'accel' | 'compass' }
    /** Puts every parameter back to the firmware's default, from the next reboot; refused while armed. */
    | { do: 'resetParams' }
    | { do: 'dfu' }
    /** Replaces the board's bootloader by the one its firmware has; refused while armed. */
    | { do: 'bootloader' }
    /** Restarts with its card as a drive of this computer (USB); refused while armed. */
    | { do: 'massStorage' }
    /** Has a Spektrum receiver bind (0 DSM2, 1 DSMX, 2 DSMX of eight channels or more); refused while armed. */
    | { do: 'bind', kind: number }
    /** Runs the checks before arming (what fails comes as messages). */
    | { do: 'prearm' }
    /** Arms whatever the checks say. */
    | { do: 'forceArm' }
    /** Holds the outputs safe (the safety switch), or lets them go. */
    | { do: 'safety', on: boolean }
    /** Gives up a landing (Plane). */
    | { do: 'abortLanding' }
    /** Flies at another altitude above home, wherever it is going (Plane). */
    | { do: 'altitude', alt: number }
    /** Releases the parachute, or ends the flight. */
    | { do: 'parachute' | 'terminate' }
    /** Starts or stops an engine. */
    | { do: 'engine', on: boolean }
    /** Takes every battery to be full. */
    | { do: 'batteryReset' }
    /** An auxiliary function, as a switch at 0 (low), 1 or 2 (high) would do it. */
    | { do: 'aux', function: number, position: number }
    /** What the mount does (MAV_MOUNT_MODE). */
    | { do: 'mountMode', mode: number }
    /** Starts or stops the camera's recording. */
    | { do: 'record', on: boolean }
    /** Sets the vehicle's clock to the computer's. */
    | { do: 'clock' }
    /** Empties the vehicle's card. */
    | { do: 'formatCard' }
    /** Switches a high-latency link. */
    | { do: 'highLatency', on: boolean }
    /** Goes on with the mission from a tag. */
    | { do: 'jumpTag', tag: number }
    /** Puts words in the vehicle's log. */
    | { do: 'note', text: string }
    /** Stops the motors whatever the vehicle is doing: one that flies falls. */
    | { do: 'emergencyStop' }

/** How often the vehicles are asked for their telemetry. */
export interface TelemetryRates {
  /** Everything (Hz, 1 to 50). */
  all: number
  /** The attitude, which moves the HUD (Hz, 0 to 100; 0: as often as everything). */
  attitude: number
  /** The position (Hz, 0 to 50; 0: as often as everything), and so on. */
  position?: number
  /** The status: the mode's, the GPS's, the mission's. */
  status?: number
  /** The radio's channels and the outputs. */
  rc?: number
  /** The sensors. */
  sensors?: number
}

/** How links are made. */
export interface LinkSettings {
  /** How long a vehicle is waited for (s, 1 to 300). */
  waitSeconds: number
  /** Whether nothing at all is sent to it. */
  readOnly: boolean
  /** Whether a serial port's line that says this computer is ready is on. */
  dtr: boolean
  /** Whether the one that asks to send is. */
  rts: boolean
  /** The folder of the links' recordings ('' for the app's own). */
  logFolder: string
  /** The folder of the user's own files of the ground's heights ('' for none). */
  elevationFolder: string
  /** Whether what comes is kept as it comes, too (.rlog). */
  rawLog?: boolean
  /** Whether the vehicle is told of to Google Earth (a server for this computer alone). */
  kmlServer?: boolean
  /** Whether missions are written as files. */
  fastMission?: boolean
}

/** A place that was looked up. */
export interface FoundPlace {
  /** Its name. */
  name: string
  /** Its latitude (°). */
  lat: number
  /** Its longitude (°). */
  lon: number
}

/** A picture of the ground. */
export interface GroundPicture {
  /** Its width (pixels). */
  width: number
  /** Its height. */
  height: number
  /** Its pixels: red, green, blue, opacity. */
  pixels: Uint8Array
  /** Where its north-western, north-eastern and south-western corners are. */
  corners: { lat: number, lon: number }[]
}

/** A map of a WMS or WMTS server. */
export interface ServiceLayer {
  /** Its name. */
  name: string
  /** The address of its tiles, with `{z}`, `{x}`, `{y}` or `{bbox}`. */
  template: string
}

/** Every request: its name, what it takes and what it gives back. */
export interface Requests {
  /** Who the backend is. */
  'app.info': { params: undefined, result: AppInfo }
  /**
   * Connects, dropping the link there was. Resolves once a vehicle is heard from: it is selected; every other vehicle heard
   * on the link is followed too.
   */
  'link.connect': { params: LinkTarget, result: LinkState }
  /** The computer's serial ports, USB devices first. */
  'link.ports': { params: undefined, result: SerialPortInfo[] }
  /** Asks the vehicles for their telemetry again. */
  'link.telemetry': { params: undefined, result: ControlOutcome }
  /** Sets how often the vehicles are asked for their telemetry, those heard already too. Numbers out of range are limited. */
  'link.rates': { params: TelemetryRates, result: TelemetryRates }
  /** Sets how links are made from now on (whether anything is sent: at once). */
  'link.settings': { params: LinkSettings, result: null }
  /** Looks for a vehicle on the serial ports, at the usual speeds; null when there is none, or while there is a link. */
  'link.find': { params: undefined, result: LinkTarget | null }
  /** Hears the other aircraft on the network too: a receiver's `host:port`, or the address of a service ('' for none). */
  'traffic.source': { params: TrafficSource, result: null }
  /** Drops the link. */
  'link.disconnect': { params: undefined, result: LinkState }
  /** The link as it is now. */
  'link.state': { params: undefined, result: LinkState }
  /** The vehicles heard on the link, and the selected one. */
  'vehicle.list': { params: undefined, result: VehicleList }
  /** Selects the vehicle the requests act on (refused for one not heard on the link). */
  'vehicle.select': { params: { system: number }, result: ControlOutcome }
  /** What is known of the vehicle now. */
  'vehicle.state': { params: VehicleTarget | undefined, result: VehicleState }
  /** The vehicle's messages received so far on this link, oldest first. */
  'vehicle.messages': { params: VehicleTarget | undefined, result: VehicleMessage[] }
  /** Arms the motors (refused by the vehicle's pre-arm checks unless they pass). */
  'vehicle.arm': { params: VehicleTarget | undefined, result: ControlOutcome }
  /** Disarms the motors. */
  'vehicle.disarm': { params: VehicleTarget | undefined, result: ControlOutcome }
  /** Changes the flight mode (the ArduPilot custom mode number). */
  'vehicle.setMode': { params: { mode: number } & VehicleTarget, result: ControlOutcome }
  /** Takes off to an altitude above home, in metres (GUIDED, armed). */
  'vehicle.takeoff': { params: { altitude: number } & VehicleTarget, result: ControlOutcome }
  /** Has the vehicle do something. */
  'vehicle.act': { params: { action: VehicleAction } & VehicleTarget, result: ControlOutcome }
  /** Reboots the vehicle (MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN); refused while armed. */
  'vehicle.reboot': { params: undefined, result: ControlOutcome }
  /**
   * Starts the full accelerometer calibration; resolves when the vehicle took the start (after it calibrated its gyroscopes).
   * One calibration at a time, refused while armed. Its course comes as `cal.accel` events.
   */
  'cal.accel.start': { params: undefined, result: ControlOutcome }
  /** Tells the vehicle it is placed as it asked (`cal.accel` in `place`). */
  'cal.accel.next': { params: undefined, result: ControlOutcome }
  /** Stops following the accelerometer calibration (nothing in the protocol cancels it: the vehicle gives up by itself). */
  'cal.accel.cancel': { params: undefined, result: ControlOutcome }
  /** The accelerometer calibration as it is now. */
  'cal.accel.state': { params: undefined, result: AccelCalState }
  /** Calibrates the level (the board's trim), the vehicle on level ground; resolves when the vehicle is done. */
  'cal.accel.level': { params: undefined, result: ControlOutcome }
  /** The simple, one-position accelerometer calibration, the vehicle level; resolves when the vehicle is done. */
  'cal.accel.simple': { params: undefined, result: ControlOutcome }
  /** Starts the onboard compass calibration of every compass. Its course comes as `cal.compass` events. */
  'cal.compass.start': { params: undefined, result: ControlOutcome }
  /** Keeps the reported result (the vehicle writes the offsets; they are used after a reboot). */
  'cal.compass.accept': { params: undefined, result: ControlOutcome }
  /** Stops the compass calibration and drops a result that was not accepted. */
  'cal.compass.cancel': { params: undefined, result: ControlOutcome }
  /** The compass calibration as it is now. */
  'cal.compass.state': { params: undefined, result: CompassCalState }
  /**
   * Spins one motor (in the test's order, A is 1) for `seconds` (at most 2) at `throttle` percent (at most 20); refused while
   * armed, or while another spins. The vehicle arms for the test and ends it by itself.
   */
  'motor.test': { params: { motor: number, throttle: number, seconds: number }, result: ControlOutcome }
  /** Stops the motor test that runs. */
  'motor.stop': { params: undefined, result: ControlOutcome }
  /** What there is firmware for (asks ArduPilot's server, the first time). */
  'firmware.catalog': { params: undefined, result: FirmwareCatalog }
  /** The versions for a board and a kind of vehicle, as they are offered. */
  'firmware.releases': { params: { platform: string, vehicle: FirmwareVehicle }, result: FirmwareRelease[] }
  /**
   * Starts writing a firmware to a flight controller on USB; resolves once started, its course comes as `firmware.state` events.
   * A connected vehicle (disarmed, on USB) is sent to its bootloader and the link is dropped; without a link, the board is
   * waited for: on `port` when one is given, or on any port that appears. Nothing is erased unless the bootloader says it is
   * the board the firmware is for. No link can be made meanwhile.
   */
  'firmware.flash': { params: { firmware: FirmwareChoice, port: string | null }, result: ControlOutcome }
  /** A firmware file (.apj) with parameters put into it, as the defaults of the vehicle it is written to. */
  'firmware.defaults': { params: { file: string, params: string }, result: FtpData }
  /** Stops before anything is erased; refused after. */
  'firmware.cancel': { params: undefined, result: ControlOutcome }
  /** Where the writing of a firmware is. */
  'firmware.state': { params: undefined, result: FirmwareState }
  /** Sends a base station's corrections to the vehicle until `rtk.stop`; how it goes comes as `rtk.state` events. */
  'rtk.start': { params: RtkSource, result: ControlOutcome }
  /** Stops sending them. */
  'rtk.stop': { params: undefined, result: ControlOutcome }
  /** How they go. */
  'rtk.state': { params: undefined, result: RtkState }
  /** All that came from the source since it was started, as it came. */
  'rtk.recorded': { params: undefined, result: Uint8Array }
  /**
   * Starts the compass/motor calibration. The vehicle arms its motors, and the throttle stick drives them, until it is stopped;
   * it is stopped by itself after three minutes, and when the link is closed.
   */
  'cal.compassmot.start': { params: undefined, result: ControlOutcome }
  /** Stops it: the vehicle keeps the result and disarms. */
  'cal.compassmot.stop': { params: undefined, result: ControlOutcome }
  /** The compass/motor calibration as it is now. */
  'cal.compassmot.state': { params: undefined, result: CompassMotState }
  /** Has an antenna tracker follow the vehicle. */
  'tracker.start': { params: TrackerSetup, result: ControlOutcome }
  /** Stops it. */
  'tracker.stop': { params: undefined, result: ControlOutcome }
  /** Turns the tracker to and fro until the radio hears the vehicle best. */
  'tracker.find': { params: undefined, result: ControlOutcome }
  /** Turns the antenna tracker's centres, also while it follows: where each axis's centre points (°). */
  'tracker.trim': { params: { pan: number, tilt: number }, result: ControlOutcome }
  /** Reads the settings of the vehicle's ESP8266 WiFi bridge. */
  'esp.load': { params: undefined, result: EspResult }
  /** Gives the WiFi bridge the settings it was made with. */
  'esp.reset': { params: undefined, result: ControlOutcome }
  /** Writes them, keeps them and restarts it. */
  'esp.save': { params: EspSettings, result: ControlOutcome }
  /**
   * Follows a CAN bus of the vehicle's, or of an adapter on a serial port (SLCAN): its nodes come as `can.state` events.
   * `allocate`: the adapter's nodes without a number are given one (on a bus where nobody else does that).
   * Refused while armed.
   */
  'can.start': { params: { bus: number, adapter?: ToolPort | undefined, allocate?: boolean }, result: ControlOutcome }
  /** Gives the bus to other programs of this computer's (SLCAN over TCP), or no more. */
  'can.share': { params: { on: boolean }, result: ControlOutcome }
  /** Follows it no more. */
  'can.stop': { params: undefined, result: ControlOutcome }
  /** Reads a node's parameters. */
  'can.params': { params: { node: number }, result: CanParamsResult }
  /** Sets parameters of a node, and has it keep them. Refused while armed. */
  'can.write': { params: { node: number, params: readonly CanParam[] }, result: ControlOutcome }
  /** Restarts a node. Refused while armed. */
  'can.restart': { params: { node: number }, result: ControlOutcome }
  /** Begins replacing a node's firmware by a .bin file's bytes; how it went comes as `can.updated`. Refused while armed. */
  'can.update': { params: { node: number, data: Uint8Array }, result: ControlOutcome }
  /** The same, by ArduPilot's for the node (an AP_Periph). */
  'can.updateOnline': { params: { node: number }, result: ControlOutcome }
  /** Looks at what is said on the bus, as `can.messages` events, or no more. */
  'can.look': { params: { on: boolean }, result: ControlOutcome }
  /** Opens a log (a DataFlash log or a tlog), in place of the one that was. */
  'log.open': { params: { name: string, data: Uint8Array }, result: LogOpened }
  /** Closes it. */
  'log.close': { params: undefined, result: ControlOutcome }
  /** An expression over the log's fields, between two times, as a graph of not too many points. */
  'log.graph': { params: { expression: string, from: number, to: number }, result: LogGraph }
  /** How strong each frequency is in an expression, between two times; taken of pieces of at most `size` values. */
  'log.spectrum': { params: { expression: string, from: number, to: number, size?: number | undefined }, result: LogSpectrum }
  /** The same, from time to time. */
  'log.spectrogram': { params: { expression: string, from: number, to: number, size: number }, result: LogSpectrogram }
  /** Flies a mission in ArduPilot's simulator (a link of its own: the vehicle's is left alone). */
  'rehearsal.start': { params: RehearsalSetup, result: ControlOutcome }
  /** Ends that. */
  'rehearsal.stop': { params: undefined, result: ControlOutcome }
  /** Starts an ArduPilot in a simulation. */
  'sitl.start': { params: SitlSetup, result: ControlOutcome }
  /** Stops it. */
  'sitl.stop': { params: undefined, result: ControlOutcome }
  /** Rows of a table of the log, as texts (the time first). */
  'log.rows': { params: { table: string, from: number, count: number }, result: string[][] }
  /** Where pictures were taken: those a camera's table (CAM, TRIG) notes, or where the vehicle was at times (null: unknown). */
  'log.places': {
    params: { table: string, delay?: number, by?: string } | { times: readonly number[], by?: string }
    result: (LogPlace | null)[]
  }
  /** What the fields of the open log mean, as ArduPilot's server says; empty when that cannot be known. */
  'log.describe': { params: undefined, result: LogWords }
  /** A log without where it was flown. */
  'log.anonymize': { params: { name: string, data: Uint8Array }, result: FtpData }
  /** The log for other programs. */
  'log.export': { params: LogExport, result: FtpData }
  /** A log's file as another kind of file; the log that is open stays as it is. */
  'log.convert': { params: { name: string, data: Uint8Array, to: LogFormat }, result: FtpData }
  /** The folder a log's file belongs in, by its vehicle; null when it is no log. */
  'log.folder': { params: { name: string, data: Uint8Array }, result: string | null }
  /** The files inside a DataFlash log's file. */
  'log.inside': { params: { data: Uint8Array }, result: { name: string, data: Uint8Array }[] }
  /** Looks at the messages of the link, or no more: they come as `inspect.messages`. */
  'inspect.look': { params: { on: boolean }, result: ControlOutcome }
  /** Asks the vehicle for a message so many times a second (0: as it likes; -1: not at all). */
  'inspect.rate': { params: { id: number, hz: number }, result: ControlOutcome }
  /** Sends something on. */
  'output.start': {
    params: { what: OutputKind, target: OutputTarget, control: boolean, cot?: CotSetup, nmea?: NmeaSetup }
    result: ControlOutcome
  }
  /** Stops sending it. */
  'output.stop': { params: { id: number }, result: ControlOutcome }
  /** Signs what is sent on this link with a passphrase ('' no more). */
  'signing.use': { params: { passphrase: string }, result: ControlOutcome }
  /** Gives the vehicle a passphrase to sign with ('' takes its own away). */
  'signing.give': { params: { passphrase: string }, result: ControlOutcome }
  /** Has the vehicle follow a GPS of this computer's, so high above home; it is sent so often (default: once a second). */
  'follow.start': { params: ToolPort & { alt: number, hz?: number }, result: ControlOutcome }
  /** Stops it. */
  'follow.stop': { params: undefined, result: ControlOutcome }
  /** Looks around the vehicle, or no more: what its sensors see comes as `around.readings`. */
  'around.look': { params: { on: boolean }, result: ControlOutcome }
  /** Passes one of the vehicle's serial ports on to programs of this computer's. Refused while armed. */
  'passthrough.start': { params: PassthroughSetup, result: ControlOutcome }
  /** Gives the vehicle its port back. */
  'passthrough.stop': { params: undefined, result: ControlOutcome }
  /** Bytes a Bluetooth LE device sent. */
  'ble.heard': { params: { id: number, data: Uint8Array }, result: ControlOutcome }
  /** A Bluetooth LE device is connected no more. */
  'ble.ended': { params: { id: number }, result: ControlOutcome }
  /** Follows where this computer is, by its GPS. */
  'base.start': { params: MovingBaseSetup, result: ControlOutcome }
  /** Follows it no more. */
  'base.stop': { params: undefined, result: ControlOutcome }
  /** Reads the parameters of a component of the vehicle's, which are told as they come. */
  'component.read': { params: { component: number }, result: ControlOutcome }
  /** Sets a parameter of the component that was read last. */
  'component.set': { params: { name: string, value: number }, result: ParamSetOutcome }
  /** Tells the transponder what to send. */
  'transponder.set': { params: TransponderSetup, result: ControlOutcome }
  /** Tells the vehicle's Remote ID transmitter what it is to send: who flies, and where they are. */
  'remoteId.start': { params: RemoteIdSetup, result: ControlOutcome }
  /** Tells it no more. */
  'remoteId.stop': { params: undefined, result: ControlOutcome }
  /** Declares an emergency in it, or takes that back. */
  'remoteId.emergency': { params: { on: boolean }, result: ControlOutcome }
  /** The parameter files of ready-made frames ArduPilot has. */
  'params.frames': { params: undefined, result: string[] }
  /** One of them, or null when it can't be had. */
  'params.frame': { params: { name: string }, result: string | null }
  /** A tile of a map, by its address: of the cache when it is there, and then only of it when offline. */
  'map.tile': { params: { url: string, offline: boolean }, result: TileResult }
  /** The airports of a part of the earth, the larger first, not all of very many. */
  'map.airports': { params: EarthBox, result: Airport[] }
  /** Throws away the tiles that are kept. */
  'map.empty': { params: undefined, result: ControlOutcome }
  /** How disturbed the earth's magnetic field is (the K-index, 0 to 9), or null when that can't be had. */
  'map.kIndex': { params: undefined, result: number | null }
  /** Looks up where a place is by its name. */
  'map.find': { params: { name: string }, result: FoundPlace[] }
  /** A picture of the ground in a GeoTIFF, or null when it can't be read. */
  'map.picture': { params: { data: Uint8Array }, result: GroundPicture | null }
  /** The maps of a WMS or WMTS server. */
  'map.layers': { params: { url: string }, result: ServiceLayer[] }
  /** How high the ground is at places (m above the sea; null: not known). */
  /** ArduPilot's files of the ground's heights, for the card of a vehicle: squares of a degree; `fine`: 30 m apart, not 100. */
  'terrain.card': { params: { squares: readonly string[], fine: boolean }, result: { name: string, data: Uint8Array }[] }
  /** Makes such files of an area, heights so many metres apart; null when that is too much. */
  'terrain.make': { params: { box: EarthBox, spacing: number }, result: TerrainFile[] | null }
  /** A file of the web, or null when it can't be had. */
  'map.file': { params: { url: string }, result: Uint8Array | null }
  /**
   *
   */
  'terrain.heights': { params: { places: { lat: number, lon: number }[] }, result: (number | null)[] }
  /** Takes a recording to play (a tlog): the link is then connected to `replay`. */
  'replay.load': { params: { name: string, data: Uint8Array }, result: ControlOutcome }
  /** Plays it at a speed (0 pauses it). */
  'replay.play': { params: { speed: number }, result: ControlOutcome }
  /** Goes to a place in it (s). */
  'replay.seek': { params: { position: number }, result: ControlOutcome }
  /** The recordings of links on this computer, the newest first. */
  'recordings.list': { params: undefined, result: Recording[] }
  /** Reads one. */
  'recordings.read': { params: { name: string }, result: FtpData }
  /** The logs on the vehicle. Refused while it is armed, as all that follow. */
  'logs.list': { params: undefined, result: VehicleLogList }
  /** Downloads one; how far it is comes as `logs.progress` events. */
  'logs.download': { params: { id: number, size: number }, result: FtpData }
  /** Erases all of them. */
  'logs.erase': { params: undefined, result: ControlOutcome }
  /** Stops what is done with them. */
  'logs.stop': { params: undefined, result: ControlOutcome }
  /** Lists a directory of the vehicle's. */
  'ftp.list': { params: { path: string }, result: FtpList }
  /** Reads a file of the vehicle's; how far it is comes as `ftp.progress` events. */
  'ftp.read': { params: { path: string }, result: FtpData }
  /** A file's checksum. */
  'ftp.sum': { params: { path: string }, result: FtpSum }
  /** Writes one. Refused while armed, as all that follow. */
  'ftp.write': { params: { path: string, data: Uint8Array }, result: ControlOutcome }
  /** Removes a file, or a directory and all that is in it. */
  'ftp.remove': { params: { path: string, directory: boolean }, result: ControlOutcome }
  /** Makes a directory. */
  'ftp.mkdir': { params: { path: string }, result: ControlOutcome }
  /** Renames a file or directory. */
  'ftp.rename': { params: { from: string, to: string }, result: ControlOutcome }
  /** Stops what is done with the files. */
  'ftp.stop': { params: undefined, result: ControlOutcome }
  /** Writes CubePilot's firmware to the CubeID at a serial port; how it goes comes as `cubeid.state` events. */
  'cubeid.start': { params: ToolPort, result: ControlOutcome }
  /** Stops it. */
  'cubeid.stop': { params: undefined, result: ControlOutcome }
  /** Has the PX4Flow at a serial port send its pictures, as `flow.image` events. */
  'flow.start': { params: ToolPort, result: ControlOutcome }
  /** Stops them. */
  'flow.stop': { params: undefined, result: ControlOutcome }
  /** Stops the vehicle's Lua scripts, and starts them again when asked. Refused while armed. */
  'scripting.stop': { params: { restart: boolean }, result: ControlOutcome }
  /** Opens a serial port as a terminal; what the device says comes as `terminal.data` events. */
  'terminal.open': { params: ToolPort, result: ControlOutcome }
  /** Closes it. */
  'terminal.close': { params: undefined, result: ControlOutcome }
  /** Writes text to the device. */
  'terminal.write': { params: { text: string }, result: ControlOutcome }
  /** The terminal as it is now. */
  'terminal.state': { params: undefined, result: TerminalState }
  /** Sets up a Bluetooth module (HC-05 or HC-06) on a serial port. Takes up to half a minute. */
  'bluetooth.setup': { params: BluetoothSetup, result: ControlOutcome }
  /** Reads the settings of the SiK radio on a port and of the one it talks to. Takes several seconds. */
  'sik.load': { params: ToolPort, result: SikResult }
  /** Writes settings to them, which restart; nothing is kept unless every one is taken. Refused while armed. */
  'sik.save': { params: SikSave, result: ControlOutcome }
  /** Asks the radio on a port again and again how well it hears; that comes as `sik.signal`. */
  'sik.watch': { params: ToolPort, result: ControlOutcome }
  /** Asks it no more. */
  'sik.unwatch': { params: undefined, result: ControlOutcome }
  /** Gives the radios their factory settings. Refused while armed. */
  'sik.reset': { params: ToolPort & { remote: boolean }, result: ControlOutcome }
  /** Gives them the key they encrypt with (hexadecimal). Refused while armed. */
  'sik.key': { params: ToolPort & { remote: boolean, key: string }, result: ControlOutcome }
  /** Has a radio put out what its RC output is now whenever it hears nothing. Refused while armed. */
  'sik.failsafe': { params: ToolPort & { remote: boolean }, result: ControlOutcome }
  /** Begins giving the radio on a port a new firmware; how it goes comes as `sik.updating`. Refused while armed. */
  'sik.update': { params: SikUpdate, result: ControlOutcome }
  /** Reads registers of a device on a bus of the vehicle's. */
  'device.read': { params: RegisterRead, result: Registers }
  /** Reads which parameters a screen of the OSD lets the sticks change (screens 5 and 6). */
  'osd.slots': { params: { screen: number }, result: OsdSlots }
  /** Gives a row of such a screen its parameter. */
  'osd.slot': { params: OsdSlotSet, result: ControlOutcome }
  /** Reads the vehicle's mission, or its fences or rally points. Its progress comes as `mission.progress` events. */
  'mission.read': { params: { kind?: MissionKind } & VehicleTarget | undefined, result: MissionReadOutcome }
  /**
   * Writes a mission to the vehicle, in place of the one it has, and reads it back: done when the vehicle holds the same
   * commands at the same places. The vehicle takes the items one by one: a write that fails half way leaves a mixture, also
   * while it flies its mission.
   */
  'mission.write': { params: { items: WireItem[], kind?: MissionKind } & VehicleTarget, result: ControlOutcome }
  /** Stops the transfer under way; a write stopped half way leaves a mixture. */
  'mission.stop': { params: VehicleTarget | undefined, result: ControlOutcome }
  /** Downloads every parameter (by file transfer where the vehicle has it, else the list). Resolves when it is over. */
  'params.download': { params: VehicleTarget | undefined, result: ParamsState }
  /** The state of the parameter list. */
  'params.state': { params: VehicleTarget | undefined, result: ParamsState }
  /** The parameters known, by name. */
  'params.list': { params: VehicleTarget | undefined, result: ParamEntry[] }
  /** Sets a parameter, and reads back what the vehicle took. */
  'params.set': { params: { name: string, value: number } & VehicleTarget, result: ParamSetOutcome }
  /** Reads some of the parameters again; what changed is told. Answers how many were read. */
  'params.read': { params: { names: readonly string[] } & VehicleTarget, result: number }
  /** ArduPilot's parameter definitions for the connected vehicle's kind and firmware version (fetched, or from the cache). */
  'params.metadata': { params: VehicleTarget | undefined, result: MetadataResult }
  /** Whether no parameter definitions at all are kept on this computer. */
  'definitions.missing': { params: undefined, result: boolean }
  /** The released versions ArduPilot's server has definitions of, the newest first (none when it can't be reached). */
  'definitions.versions': { params: undefined, result: Partial<Record<DefinitionsVehicle, string[]>> }
  /** Downloads the definitions of a version (null: the latest), to be there without internet. */
  'definitions.download': { params: { vehicle: DefinitionsVehicle, version: string | null }, result: ControlOutcome }
  /**
   * The firmware default of every parameter of the last download, when the vehicle sent them with the list (by file transfer,
   * ArduPilot's `param.pck?withdefaults=1`); null when they are not known.
   */
  'params.defaults': { params: VehicleTarget | undefined, result: ParamDefault[] | null }
}

/** Every event the backend sends without being asked. */
export interface Events {
  /** A log line. */
  'app.log': LogEntry
  /** The link changed. */
  'link.state': LinkState
  /** The vehicles heard on the link changed (one heard, lost or back), or another was selected. */
  'vehicle.list': VehicleList
  /** A vehicle's state changed: sent at most `STATE_HZ` times a second per vehicle, the whole state each time. */
  'vehicle.state': VehicleUpdate
  /** A message from a vehicle. */
  'vehicle.message': VehicleMessage
  /** The accelerometer calibration changed. */
  'cal.accel': AccelCalState
  /** The compass calibration changed (progress included). */
  'cal.compass': CompassCalState
  /** The compass/motor calibration changed. */
  'cal.compassmot': CompassMotState
  /** The writing of a firmware went on. */
  'firmware.state': FirmwareState
  /** The RTK corrections went on. */
  'rtk.state': RtkState
  /** The vehicle's components other than the autopilot, as they are heard. */
  'component.list': Component[]
  /** The parameters of the component that is read. */
  'component.params': ComponentParams
  /** How the transponder is (null: nothing is heard of it). */
  'transponder.state': TransponderState | null
  /** The antenna tracker was started, stopped or turned. */
  'tracker.state': TrackerState
  /** The update of a SiK radio went on. */
  'sik.updating': SikUpdateState
  /** How well the radios hear. */
  'sik.signal': SikSignal
  /** The nodes of the CAN bus that is followed. */
  'can.state': CanState
  /** What is said on the CAN bus, while it is looked at. */
  'can.messages': CanMessage[]
  /** A node of the CAN bus logs something. */
  'can.log': CanLog
  /** The firmware of a node was replaced, or could not be. */
  'can.updated': ControlOutcome
  /** The other aircraft that are heard. */
  'traffic.list': Aircraft[]
  /** The pictures the vehicle has taken since it was connected to. */
  'shots.list': Shot[]
  /** How the rehearsal goes. */
  'rehearsal.state': RehearsalState
  /** How the simulation goes. */
  'sitl.state': SitlState
  /** The messages of the link, while they are looked at. */
  'inspect.messages': HeardMessage[]
  /** What is sent on. */
  'output.list': Output[]
  /** The vehicle that follows this computer's GPS. */
  'follow.state': FollowState
  /** What the vehicle's sensors see around it, while it is looked at. */
  'around.readings': ProximityReading[]
  /** How the passthrough goes. */
  'passthrough.state': PassthroughState
  /** Bytes for a Bluetooth LE device. */
  'ble.write': { id: number, data: Uint8Array }
  /** A Bluetooth LE device is needed no more. */
  'ble.close': { id: number }
  /** Where this computer is. */
  'base.state': MovingBaseState
  /** The vehicle's Remote ID. */
  'remoteId.state': RemoteIdState
  /** Where the recording that is played is; null once none is. */
  'replay.state': ReplayState | null
  /** How far the download of a log is; null once it is over. */
  'logs.progress': LogProgress | null
  /** How far the transfer of a file is; null once it is over. */
  'ftp.progress': FtpProgress | null
  /** The update of a CubeID went on. */
  'cubeid.state': CubeIdState
  /** A PX4Flow's pictures were started or stopped. */
  'flow.state': FlowState
  /** A picture of a PX4Flow came. */
  'flow.image': FlowImage
  /** The terminal was opened or closed. */
  'terminal.state': TerminalState
  /** The device at the terminal said something. */
  'terminal.data': { text: string }
  /** A mission's read or write went on. */
  'mission.progress': MissionProgress
  /** The selected vehicle's parameter list changed state (progress included); another selected says nothing here. */
  'params.state': ParamsState
  /** The selected vehicle's parameters changed value: set from here, or by the vehicle or another ground station. */
  'params.changed': ParamEntry[]
}

/** How often the backend sends the vehicle's state at most (the reactive path; docs/ELECTRON-UI.md, "Telemetry"). */
export const STATE_HZ = 10
