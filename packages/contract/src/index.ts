// The contract between the UI and the backend: every request the UI may make, with its parameters and result, and every
// event the backend may send. Types only, so both sides agree at compile time. Bump CONTRACT_VERSION on any change that
// isn't backward compatible.
import type { VehicleState } from '@flight-deck/vehicle'

export type {
  AttitudeState, BatteryState, GpsState, HeartbeatState, HomeState, HudState, PositionState, RcState, VehicleState,
} from '@flight-deck/vehicle'

// ArduPilot's flight modes by vehicle: plain data (`@flight-deck/vehicle/modes` imports nothing), which the UI may have.
export { type ModeFamily, type ModeOption, modeFamilyOf, modeName, modeOptions } from '@flight-deck/vehicle/modes'

/** The version of this contract; the UI refuses a backend that speaks another one. */
export const CONTRACT_VERSION = 8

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
 * Where the vehicle is reached: the simulator in the backend, or a MAVLink stream. `udp` listens on a local port (`host`
 * is the local address, default every interface) and answers whoever sends first, as Mission Planner's UDP; `udpout` sends
 * first, to a vehicle at `host`:`port` that waits for a ground station (Mission Planner's UDPCl); `tcp` connects to `host`
 * :`port`; `serial` opens a serial port at a baud rate.
 */
export type LinkTarget
  = | { kind: 'sim' }
    | { kind: 'udp', port: number, host?: string }
    | { kind: 'udpout', host: string, port: number }
    | { kind: 'tcp', host: string, port: number }
    | { kind: 'serial', path: string, baud: number }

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
 * The link to the vehicle. `lost`: still open, but the vehicle hasn't been heard for a while (`since`, ms since the epoch);
 * it is `connected` again at its next heartbeat. `failed` says why; `ended` when the connection was made and then ended by
 * itself (a cable pulled), rather than not made.
 */
export type LinkState
  = | { kind: 'disconnected' }
    | { kind: 'connecting', target: LinkTarget }
    | { kind: 'connected', target: LinkTarget, system: number }
    | { kind: 'lost', target: LinkTarget, system: number, since: number }
    | { kind: 'failed', target: LinkTarget, error: string, ended?: boolean }

/** A message from the vehicle (STATUSTEXT), whole. */
export interface VehicleMessage {
  /** When it arrived, in milliseconds since the epoch. */
  at: number
  /** MAV_SEVERITY: 0 emergency … 7 debug. */
  severity: number
  /** The text. */
  text: string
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

/** Every request: its name, what it takes and what it gives back. */
export interface Requests {
  /** Who the backend is. */
  'app.info': { params: undefined, result: AppInfo }
  /** Connects to a vehicle (one at a time for now), dropping the link there was. Resolves once it is heard from. */
  'link.connect': { params: LinkTarget, result: LinkState }
  /** The computer's serial ports, USB devices first. */
  'link.ports': { params: undefined, result: SerialPortInfo[] }
  /** Drops the link. */
  'link.disconnect': { params: undefined, result: LinkState }
  /** The link as it is now. */
  'link.state': { params: undefined, result: LinkState }
  /** What is known of the vehicle now. */
  'vehicle.state': { params: undefined, result: VehicleState }
  /** The messages received so far on this link, oldest first. */
  'vehicle.messages': { params: undefined, result: VehicleMessage[] }
  /** Arms the motors (refused by the vehicle's pre-arm checks unless they pass). */
  'vehicle.arm': { params: undefined, result: ControlOutcome }
  /** Disarms the motors. */
  'vehicle.disarm': { params: undefined, result: ControlOutcome }
  /** Changes the flight mode (the ArduPilot custom mode number). */
  'vehicle.setMode': { params: { mode: number }, result: ControlOutcome }
  /** Takes off to an altitude above home, in metres (GUIDED, armed). */
  'vehicle.takeoff': { params: { altitude: number }, result: ControlOutcome }
  /** Downloads every parameter (by file transfer where the vehicle has it, else the list). Resolves when it is over. */
  'params.download': { params: undefined, result: ParamsState }
  /** The state of the parameter list. */
  'params.state': { params: undefined, result: ParamsState }
  /** The parameters known, by name. */
  'params.list': { params: undefined, result: ParamEntry[] }
  /** Sets a parameter, and reads back what the vehicle took. */
  'params.set': { params: { name: string, value: number }, result: ParamSetOutcome }
  /** ArduPilot's parameter definitions for the connected vehicle's kind and firmware version (fetched, or from the cache). */
  'params.metadata': { params: undefined, result: MetadataResult }
  /**
   * The firmware default of every parameter of the last download, when the vehicle sent them with the list (by file transfer,
   * ArduPilot's `param.pck?withdefaults=1`); null when they are not known.
   */
  'params.defaults': { params: undefined, result: ParamDefault[] | null }
}

/** Every event the backend sends without being asked. */
export interface Events {
  /** A log line. */
  'app.log': LogEntry
  /** The link changed. */
  'link.state': LinkState
  /** The vehicle's state changed: sent at most `STATE_HZ` times a second, the whole state each time. */
  'vehicle.state': VehicleState
  /** A message from the vehicle. */
  'vehicle.message': VehicleMessage
  /** The parameter list changed state (progress included). */
  'params.state': ParamsState
  /** Parameters changed value: set from here, or by the vehicle or another ground station. */
  'params.changed': ParamEntry[]
}

/** How often the backend sends the vehicle's state at most (the reactive path; docs/ELECTRON-UI.md, "Telemetry"). */
export const STATE_HZ = 10
