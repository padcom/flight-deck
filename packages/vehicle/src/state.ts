// What is known of one vehicle, made from the messages it sends: the part of Mission Planner's CurrentState that Flight
// Data shows first (attitude, position, speeds, battery, GPS, mode, home), and the radio's channels (RC_CHANNELS, for the
// Setup pages that show a channel live: Flight Modes). Every group is null until its message has arrived, and carries
// when it arrived (`at`, ms on the caller's clock), so a reader can tell a live value from the last one heard. Values are
// in SI units and degrees, never MAVLink's scaled integers. The state is plain data: it crosses the contract as it is.
import {
  Attitude, GlobalPositionInt, GpsRawInt, Heartbeat, HomePosition, type MavLinkData, MavModeFlag, RcChannels, SysStatus, VfrHud,
} from '@flight-deck/mavlink'
import { modeName } from './modes'
import { rcReadingOf } from './rcchannels'
import { type Values, valuesOf } from './values'

/** The heartbeat: what the vehicle is and what it is doing. */
export interface HeartbeatState {
  /** MAV_TYPE. */
  type: number
  /** MAV_AUTOPILOT. */
  autopilot: number
  /** The custom (ArduPilot) mode number. */
  mode: number
  /** The mode's name (`LOITER`), or `MODE 42` for one this vehicle type doesn't define. */
  modeName: string
  /** Whether the motors are armed. */
  armed: boolean
  /** MAV_STATE. */
  systemStatus: number
  /** When it arrived. */
  at: number
}

/**
 * Roll, pitch and yaw, in degrees (roll positive right wing down, pitch positive nose up, yaw 0 … 360), and how fast they
 * change, in degrees per second.
 */
export interface AttitudeState {
  /**
   *
   */
  roll: number
  /**
   *
   */
  pitch: number
  /**
   *
   */
  yaw: number
  /** Roll speed, degrees per second. */
  rollSpeed: number
  /** Pitch speed, degrees per second. */
  pitchSpeed: number
  /** Yaw speed, degrees per second. */
  yawSpeed: number
  /** When it arrived. */
  at: number
}

/** Where the vehicle is (GLOBAL_POSITION_INT). */
export interface PositionState {
  /** Latitude, degrees. */
  lat: number
  /** Longitude, degrees. */
  lon: number
  /** Altitude above mean sea level, metres. */
  altMsl: number
  /** Altitude above home, metres. */
  altRel: number
  /** Velocity north, east and down, metres per second. */
  vn: number
  /**
   *
   */
  ve: number
  /**
   *
   */
  vd: number
  /** Heading, degrees, or null when unknown. */
  heading: number | null
  /** When it arrived. */
  at: number
}

/** What a HUD shows (VFR_HUD). */
export interface HudState {
  /** Airspeed, metres per second. */
  airspeed: number
  /** Ground speed, metres per second. */
  groundspeed: number
  /** Heading, degrees. */
  heading: number
  /** Throttle, percent. */
  throttle: number
  /** Climb rate, metres per second, positive up. */
  climb: number
  /** When it arrived. */
  at: number
}

/** The main battery (SYS_STATUS). */
export interface BatteryState {
  /** Volts. */
  voltage: number
  /** Amps, or null when the vehicle doesn't measure it. */
  current: number | null
  /** Charge left, percent, or null when unknown. */
  remaining: number | null
  /** When it arrived. */
  at: number
}

/** The GPS (GPS_RAW_INT). */
export interface GpsState {
  /** GPS_FIX_TYPE. */
  fix: number
  /** Satellites seen, or null when unknown. */
  satellites: number | null
  /** Horizontal dilution of precision, or null when unknown. */
  hdop: number | null
  /** How much higher the sea's level is there than the ellipsoid (m), or null when the vehicle does not say. */
  geoid: number | null
  /** When it arrived. */
  at: number
}

/** Home (HOME_POSITION). */
export interface HomeState {
  /** Latitude, degrees. */
  lat: number
  /** Longitude, degrees. */
  lon: number
  /** Altitude above mean sea level, metres. */
  alt: number
  /** When it arrived. */
  at: number
}

/** The radio's channels as the vehicle reads them (RC_CHANNELS). */
export interface RcState {
  /** The pulse of each channel the receiver has, in µs (channel 1 first); 0 for a channel with no pulse. */
  channels: number[]
  /** The signal strength, 0 to 254 as the receiver says it, or -1 when unknown. */
  rssi: number
  /** When it arrived. */
  at: number
}

/** Everything known of a vehicle. */
export interface VehicleState {
  /**
   *
   */
  heartbeat: HeartbeatState | null
  /**
   *
   */
  attitude: AttitudeState | null
  /**
   *
   */
  position: PositionState | null
  /**
   *
   */
  hud: HudState | null
  /**
   *
   */
  battery: BatteryState | null
  /**
   *
   */
  gps: GpsState | null
  /**
   *
   */
  home: HomeState | null
  /** The radio's channels. */
  rc: RcState | null
  /** The other values it says, by name (values.ts), and `timeInAir`: the seconds it has flown since it was connected. */
  values: Values
}

/**
 * The state before anything has arrived.
 *
 * @returns it
 */
export function emptyState(): VehicleState {
  return {
    heartbeat: null, attitude: null, position: null, hud: null, battery: null, gps: null, home: null, rc: null, values: {},
  }
}

const DEG = 180 / Math.PI
const E7 = 1e7
/**
 * Degrees from 0 to 360.
 *
 * @param radians an angle
 * @returns the same in degrees, 0 … 360
 */
function heading(radians: number): number {
  return ((radians * DEG) % 360 + 360) % 360
}

/**
 * A value, or null when the vehicle sends its "unknown" marker.
 *
 * @param value the value
 * @param unknown the marker
 * @param scale what to multiply a known value by
 * @returns the value, or null
 */
function known(value: number, unknown: number, scale = 1): number | null {
  return value === unknown ? null : value * scale
}

/** How each message changes the state: the group it sets. */
type Update = (message: never, at: number) => Partial<VehicleState>

const UPDATES = new Map<number, Update>([
  [Heartbeat.MSG_ID, (m: Heartbeat, at: number) => ({
    heartbeat: {
      type: m.type, autopilot: m.autopilot, mode: m.customMode, modeName: modeName(m.type, m.customMode),
      armed: (m.baseMode & MavModeFlag.SAFETY_ARMED) !== 0, systemStatus: m.systemStatus, at,
    },
  })],
  [Attitude.MSG_ID, (m: Attitude, at: number) => ({
    attitude: {
      roll: m.roll * DEG, pitch: m.pitch * DEG, yaw: heading(m.yaw),
      rollSpeed: m.rollspeed * DEG, pitchSpeed: m.pitchspeed * DEG, yawSpeed: m.yawspeed * DEG, at,
    },
  })],
  [GlobalPositionInt.MSG_ID, (m: GlobalPositionInt, at: number) => ({
    position: {
      lat: m.lat / E7, lon: m.lon / E7, altMsl: m.alt / 1000, altRel: m.relativeAlt / 1000,
      vn: m.vx / 100, ve: m.vy / 100, vd: m.vz / 100, heading: known(m.hdg, 65_535, 0.01), at,
    },
  })],
  [VfrHud.MSG_ID, (m: VfrHud, at: number) => ({
    hud: {
      airspeed: m.airspeed, groundspeed: m.groundspeed, heading: m.heading, throttle: m.throttle, climb: m.climb, at,
    },
  })],
  [SysStatus.MSG_ID, (m: SysStatus, at: number) => ({
    battery: {
      voltage: m.voltageBattery / 1000, current: known(m.currentBattery, -1, 0.01), remaining: known(m.batteryRemaining, -1), at,
    },
  })],
  [GpsRawInt.MSG_ID, (m: GpsRawInt, at: number) => ({
    gps: {
      fix: m.fixType, satellites: known(m.satellitesVisible, 255), hdop: known(m.eph, 65_535, 0.01),
      geoid: m.altEllipsoid === 0 ? null : (m.altEllipsoid - m.alt) / 1000, at,
    },
  })],
  [HomePosition.MSG_ID, (m: HomePosition, at: number) => ({
    home: { lat: m.latitude / E7, lon: m.longitude / E7, alt: m.altitude / 1000, at },
  })],
  [RcChannels.MSG_ID, (m: RcChannels, at: number) => {
    const { pulses, rssi } = rcReadingOf(m)

    return { rc: { channels: pulses, rssi, at } }
  }],
] as [number, Update][])

/** The throttle (percent) and the speed (m/s) over which an armed vehicle is taken to fly, as Mission Planner does. */
const FLYING_THROTTLE = 12
const FLYING_SPEED = 3

/** The longest time between two heartbeats that is counted as flown (ms): a vehicle that was lost was not seen flying. */
const LONGEST_BEAT = 5000

/**
 * Whether a vehicle that is armed seems to fly.
 *
 * @param hud its speed and throttle
 * @returns true when its throttle is up or it moves
 */
function moves(hud: HudState | null): boolean {
  return hud !== null && (hud.throttle > FLYING_THROTTLE || hud.groundspeed > FLYING_SPEED)
}

/**
 * Whether a vehicle seems to fly.
 *
 * @param heartbeat its heartbeat
 * @param hud its speed and throttle
 * @returns true when it is armed and its throttle is up or it moves
 */
function flies(heartbeat: HeartbeatState, hud: HudState | null): boolean {
  return heartbeat.armed && moves(hud)
}

/**
 * The seconds flown between two heartbeats.
 *
 * @param state the state at the first
 * @param at when the second arrived
 * @returns the seconds: 0 when it did not fly, or was lost meanwhile
 */
function flownSince(state: VehicleState, at: number): number {
  if (state.heartbeat === null) {
    return 0
  }
  const since = at - state.heartbeat.at

  return since <= LONGEST_BEAT && flies(state.heartbeat, state.hud) ? since / 1000 : 0
}

/**
 * The seconds armed between two heartbeats.
 *
 * @param state the state at the first
 * @param at when the second arrived
 * @returns the seconds
 */
function armedSince(state: VehicleState, at: number): number {
  const { heartbeat } = state

  return heartbeat?.armed === true ? Math.min(at - heartbeat.at, LONGEST_BEAT) / 1000 : 0
}

/**
 * What is counted from one heartbeat to the next: the time flown, the time armed and the way gone.
 *
 * @param state the state at the first
 * @param at when the second arrived
 * @returns the values
 */
function countedSince(state: VehicleState, at: number): Values {
  const before = { timeInAir: 0, timeArmed: 0, wayGone: 0, ...state.values }
  const flown = flownSince(state, at)
  const gone = state.hud === null ? 0 : flown * state.hud.groundspeed

  return {
    timeInAir: before.timeInAir! + flown, timeArmed: before.timeArmed! + armedSince(state, at), wayGone: before.wayGone! + gone,
  }
}

/**
 * The values a message gives: the time flown, at a heartbeat, else what values.ts reads.
 *
 * @param state the state before
 * @param message the message
 * @param at when it arrived
 * @returns the values, or undefined when it gives none
 */
function valuesFrom(state: VehicleState, message: MavLinkData, at: number): Values | undefined {
  return message.info().id === Heartbeat.MSG_ID ? countedSince(state, at) : valuesOf(message)
}

/**
 * The state after a message: the group the message sets, replaced, and the values it gives; the same object when the message
 * changes nothing.
 *
 * @param state the state before
 * @param message the message
 * @param at when it arrived
 * @returns the state after
 */
export function applyMessage(state: VehicleState, message: MavLinkData, at: number): VehicleState {
  const changes = UPDATES.get(message.info().id)?.(message as never, at)
  const values = valuesFrom(state, message, at)
  if (values === undefined) {
    return changes === undefined ? state : { ...state, ...changes }
  }

  return { ...state, ...changes, values: { ...state.values, ...values } }
}
