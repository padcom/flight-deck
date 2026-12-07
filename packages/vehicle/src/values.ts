// The rest of what a vehicle says in numbers: values a person may want to read (Mission Planner's Quick view offers them) and
// nothing else in the app uses, by name. Flat, so that a new one is a line here. In SI units and degrees unless the name's own
// unit is usual (mAh, hPa, mg); null for one the vehicle says it doesn't know.
import {
  BatteryStatus, DistanceSensor, EkfStatusReport, EscTelemetry1To4, Gps2Raw, GpsRawInt, type MavLinkData, MavSensorOrientation,
  McuStatus, MemInfo, MissionCurrent, NavControllerOutput, PowerStatus, RawImu, Rpm, ScaledPressure, ServoOutputRaw, SysStatus,
  SystemTime, TerrainReport, Vibration, Wind,
} from '@flight-deck/mavlink'
import { MORE_READS, healthOf } from './moreValues'

/** Values by name; null for one that is unknown. */
export type Values = Readonly<Record<string, number | null>>

/** The largest 16-bit numbers, which say "unknown". */
const U16 = 65_535
const I16 = 32_767

/**
 * A value, or null when it is the one that says "unknown".
 *
 * @param value the value
 * @param unknown the one that says so
 * @param scale what a known value is multiplied by
 * @returns the value, or null
 */
function known(value: number, unknown: number, scale = 1): number | null {
  return value === unknown ? null : value * scale
}

/**
 * Numbered values: `name1`, `name2`, and so on.
 *
 * @param name the name
 * @param numbers the values
 * @param scale what each is multiplied by
 * @returns the values by name
 */
function numbered(name: string, numbers: readonly number[], scale = 1): Values {
  return Object.fromEntries(numbers.map((n, i) => [`${name}${i + 1}`, n * scale]))
}

/**
 * The volts of a battery: its cells' together (the first carries the whole of a battery whose cells are not measured).
 *
 * @param cells the millivolts of each
 * @returns volts, or null when none is known
 */
function voltsOf(cells: readonly number[]): number | null {
  const there = cells.filter(mv => mv !== U16)

  return there.length === 0 ? null : there.reduce((sum, mv) => sum + mv, 0) / 1000
}

/**
 * The volts of the lowest cell.
 *
 * @param cells the cells' millivolts, as BATTERY_STATUS has them
 * @returns the volts, or null when the cells are not measured (one number is the whole battery's)
 */
function lowestCell(cells: readonly number[]): number | null {
  const there = cells.filter(mv => mv !== U16 && mv > 0)

  return there.length < 2 ? null : Math.min(...there) / 1000
}

/**
 * The values of the third battery and those after it.
 *
 * @param m the message
 * @returns the values, named by its number
 */
function laterBattery(m: BatteryStatus): Values {
  const n = m.id + 1

  return {
    [`batVoltage${n}`]: voltsOf(m.voltages), [`batCurrent${n}`]: known(m.currentBattery, -1, 0.01),
    [`batRemaining${n}`]: known(m.batteryRemaining, -1),
  }
}

/**
 * A battery: what the first has used, or all there is of the second (the first's volts and amps are SYS_STATUS's).
 *
 * @param m the message
 * @returns the values
 */
function battery(m: BatteryStatus): Values {
  const first = {
    consumed: known(m.currentConsumed, -1), batteryTemp: known(m.temperature, I16, 0.01),
    batteryTime: known(m.timeRemaining, 0), cellLowest: lowestCell(m.voltages),
  }
  const second = {
    battery2Voltage: voltsOf(m.voltages), battery2Current: known(m.currentBattery, -1, 0.01),
    battery2Remaining: known(m.batteryRemaining, -1), battery2Consumed: known(m.currentConsumed, -1),
  }

  return [first, second][m.id] ?? laterBattery(m)
}

/**
 * The pulses of the outputs (the main port's message has sixteen).
 *
 * @param m the message
 * @returns the values
 */
function servos(m: ServoOutputRaw): Values {
  const pulses = Array.from({ length: 16 }, (_, i) => Number(m[`servo${i + 1}Raw` as keyof ServoOutputRaw]))

  return m.port === 0 ? numbered('servo', pulses) : Object.fromEntries(pulses.map((us, i) => [`servo${i + 17}`, us]))
}

/** How each message gives values. */
type Read = (m: never) => Values

const READS = new Map<number, Read>([
  [NavControllerOutput.MSG_ID, (m: NavControllerOutput) => ({
    wpDist: m.wpDist, wpBearing: m.targetBearing, navBearing: m.navBearing, navRoll: m.navRoll, navPitch: m.navPitch,
    altError: m.altError, speedError: m.aspdError / 100, xtrackError: m.xtrackError,
  })],
  [MissionCurrent.MSG_ID, (m: MissionCurrent) => ({
    // (0: the vehicle doesn't say; the largest: it has none)
    wpNumber: m.seq, missionTotal: m.total === U16 ? 0 : known(m.total, 0),
  })],
  [Vibration.MSG_ID, (m: Vibration) => ({
    vibeX: m.vibrationX, vibeY: m.vibrationY, vibeZ: m.vibrationZ, clip1: m.clipping0, clip2: m.clipping1, clip3: m.clipping2,
  })],
  [PowerStatus.MSG_ID, (m: PowerStatus) => ({ boardVoltage: m.Vcc / 1000, servoVoltage: m.Vservo / 1000 })],
  [BatteryStatus.MSG_ID, battery],
  [Wind.MSG_ID, (m: Wind) => ({ windDirection: ((m.direction % 360) + 360) % 360, windSpeed: m.speed })],
  [DistanceSensor.MSG_ID, (m: DistanceSensor): Values => ({
    [`range${m.id + 1}`]: m.currentDistance / 100,
    ...m.orientation === Number(MavSensorOrientation.PITCH_270) ? { rangefinder: m.currentDistance / 100 } : {},
  })],
  [EkfStatusReport.MSG_ID, (m: EkfStatusReport) => ({
    ekfVelocity: m.velocityVariance, ekfHorizontal: m.posHorizVariance, ekfVertical: m.posVertVariance,
    ekfCompass: m.compassVariance, ekfTerrain: m.terrainAltVariance, ekfFlags: m.flags,
  })],
  [ServoOutputRaw.MSG_ID, servos],
  [ScaledPressure.MSG_ID, (m: ScaledPressure) => ({ pressure: m.pressAbs, baroTemp: m.temperature / 100 })],
  [RawImu.MSG_ID, (m: RawImu) => ({
    accX: m.xacc, accY: m.yacc, accZ: m.zacc, gyroX: m.xgyro, gyroY: m.ygyro, gyroZ: m.zgyro, magX: m.xmag, magY: m.ymag,
    magZ: m.zmag, imuTemp: known(m.temperature, 0, 0.01),
  })],
  [TerrainReport.MSG_ID, (m: TerrainReport) => ({
    groundAlt: m.spacing === 0 ? null : m.terrainHeight, terrainAlt: m.spacing === 0 ? null : m.currentHeight,
  })],
  [MemInfo.MSG_ID, (m: MemInfo) => ({ freeMemory: m.freemem32 === 0 ? m.freemem : m.freemem32 })],
  [GpsRawInt.MSG_ID, (m: GpsRawInt) => ({
    gpsAlt: m.alt / 1000, gpsSpeed: known(m.vel, U16, 0.01), gpsCourse: known(m.cog, U16, 0.01), vdop: known(m.epv, U16, 0.01),
    gpsAccuracy: known(m.hAcc, 0, 0.001), gpsAltAccuracy: known(m.vAcc, 0, 0.001),
  })],
  [Gps2Raw.MSG_ID, (m: Gps2Raw) => ({
    gps2Fix: m.fixType, gps2Satellites: known(m.satellitesVisible, 255), gps2Hdop: known(m.eph, U16, 0.01),
  })],
  [SysStatus.MSG_ID, (m: SysStatus) => ({ ...healthOf(m), load: m.load / 10, dropRate: m.dropRateComm / 100 })],
  [McuStatus.MSG_ID, (m: McuStatus) => ({ mcuTemp: m.MCUTemperature / 100, mcuVoltage: m.MCUVoltage / 1000 })],
  [EscTelemetry1To4.MSG_ID, (m: EscTelemetry1To4) => ({
    ...numbered('escRpm', m.rpm), ...numbered('escTemp', m.temperature), ...numbered('escCurrent', m.current, 0.01),
  })],
  [Rpm.MSG_ID, (m: Rpm) => ({ rpm1: m.rpm1, rpm2: m.rpm2 })],
  ...MORE_READS,
  [SystemTime.MSG_ID, (m: SystemTime) => ({ bootTime: m.timeBootMs / 1000 })],
] as [number, Read][])

/**
 * The values a message gives.
 *
 * @param message the message
 * @returns the values by name (one that is not a number is unknown), or undefined for a message that gives none
 */
export function valuesOf(message: MavLinkData): Values | undefined {
  const values = READS.get(message.info().id)?.(message as never)
  const entries = Object.entries(values ?? {}).map(([name, n]) => [name, Number.isFinite(n) ? n : null] as const)

  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}
