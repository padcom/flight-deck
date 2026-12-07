// More of what a vehicle says in numbers (see values.ts): its health, the controllers being tuned, the radio, the second and
// later of its sensors, batteries and motors, and the values its own scripts name.
import {
  Ahrs2, AoaSsa, EfiStatus, EscTelemetry13To16, EscTelemetry5To8, EscTelemetry9To12, ExtendedSysState, FenceStatus,
  GeneratorStatus, MavSysStatusSensor, NamedValueFloat, PidTuning,
  PositionTargetGlobalInt, Radio, RadioStatus, ScaledImu2, ScaledImu3, ScaledPressure2,
  type SysStatus,
} from '@flight-deck/mavlink'

/** Values by name. */
type Values = Readonly<Record<string, number | null>>

/** Reads a message. */
type Read = (m: never) => Values

const DEGREES = 180 / Math.PI

/** What PID_TUNING calls the axes, by PID_TUNING_AXIS. */
const AXES = ['', 'Roll', 'Pitch', 'Yaw', 'AccZ', 'Steer', 'Landing']

/**
 * What a vehicle's health is, as SYS_STATUS says it.
 *
 * @param m the message
 * @returns what is wrong (as bits of MAV_SYS_STATUS_SENSOR), whether it is ready to arm and whether its outputs are safe (1, 0,
 * or null when it doesn't say)
 */
export function healthOf(m: SysStatus): Values {
  const [present, enabled, health] = [
    m.onboardControlSensorsPresent, m.onboardControlSensorsEnabled, m.onboardControlSensorsHealth,
  ]
  const used = present & enabled
  const { PREARM_CHECK, SENSOR_MOTOR_OUTPUTS } = MavSysStatusSensor
  const ready = (used & PREARM_CHECK) === 0 ? null : Number((health & PREARM_CHECK) !== 0)
  const safe = (present & SENSOR_MOTOR_OUTPUTS) === 0 ? null : Number((enabled & SENSOR_MOTOR_OUTPUTS) === 0)

  return { sensorsBad: (used & ~health) >>> 0, prearmReady: ready, outputsSafe: safe }
}

/**
 * The values of four motors' controllers.
 *
 * @param first the number of the first
 * @returns reads them
 */
function escs(first: number): (m: EscTelemetry5To8) => Values {
  const numbered = (name: string, list: readonly number[], scale: number): [string, number][] => list
    .map((value, i) => [`${name}${first + i}`, value * scale])

  return m => Object.fromEntries([
    ...numbered('escRpm', m.rpm, 1), ...numbered('escTemp', m.temperature, 1), ...numbered('escCurrent', m.current, 0.01),
  ])
}

/**
 * The values of a second or third IMU.
 *
 * @param number which
 * @returns reads them
 */
function imu(number: number): (m: ScaledImu2) => Values {
  return m => Object.fromEntries(Object.entries({
    accX: m.xacc, accY: m.yacc, accZ: m.zacc, gyroX: m.xgyro, gyroY: m.ygyro, gyroZ: m.zgyro, magX: m.xmag, magY: m.ymag,
    magZ: m.zmag, imuTemp: m.temperature === 0 ? null : m.temperature / 100,
  }).map(([name, value]) => [`imu${number}.${name}`, value]))
}

/**
 * What a radio says of its link.
 *
 * @param m the message
 * @returns the values
 */
function radio(m: RadioStatus): Values {
  return {
    radioRssi: m.rssi, radioRemRssi: m.remrssi, radioNoise: m.noise, radioRemNoise: m.remnoise, radioBuffer: m.txbuf,
    radioErrors: m.rxerrors,
  }
}

/**
 * How a controller is doing.
 *
 * @param m the message
 * @returns the values, named by the axis
 */
function pid(m: PidTuning): Values {
  const axis = AXES[m.axis]
  const values = { Target: m.desired, Actual: m.achieved, P: m.P, I: m.I, D: m.D, Ff: m.FF }

  return axis ? Object.fromEntries(Object.entries(values).map(([name, value]) => [`pid${axis}${name}`, value])) : {}
}

/** POSITION_TARGET_TYPEMASK's bits that say there is no place in it. */
const NO_PLACE = 0b11

/**
 * Where the vehicle is told to be.
 *
 * @param m the message
 * @returns the place, its parts null when it is told a speed and no place
 */
function target(m: PositionTargetGlobalInt): Values {
  const none = (m.typeMask & NO_PLACE) !== 0 || Math.hypot(m.latInt, m.lonInt) === 0
  const [targetLat, targetLon] = none ? [null, null] : [m.latInt / 1e7, m.lonInt / 1e7]

  return { targetLat, targetLon }
}

// The messages and how they are read.
const READS = new Map<number, Read>([
  [PidTuning.MSG_ID, pid],
  [PositionTargetGlobalInt.MSG_ID, target],
  [RadioStatus.MSG_ID, radio],
  [Radio.MSG_ID, radio],
  [EscTelemetry5To8.MSG_ID, escs(5)],
  [EscTelemetry9To12.MSG_ID, escs(9)],
  [EscTelemetry13To16.MSG_ID, escs(13)],
  [ScaledImu2.MSG_ID, imu(2)],
  [ScaledImu3.MSG_ID, imu(3)],
  [ScaledPressure2.MSG_ID, (m: ScaledPressure2) => ({ pressure2: m.pressAbs, baroTemp2: m.temperature / 100 })],
  [Ahrs2.MSG_ID, (m: Ahrs2) => ({ ahrs2Roll: m.roll * DEGREES, ahrs2Pitch: m.pitch * DEGREES, ahrs2Altitude: m.altitude })],
  [AoaSsa.MSG_ID, (m: AoaSsa) => ({ aoa: m.AOA, ssa: m.SSA })],
  [ExtendedSysState.MSG_ID, (m: ExtendedSysState) => ({ landedState: m.landedState, vtolState: m.vtolState })],
  [FenceStatus.MSG_ID, (m: FenceStatus) => ({ fenceBreached: m.breachStatus, fenceBreaches: m.breachCount })],
  [EfiStatus.MSG_ID, (m: EfiStatus) => ({
    efiRpm: m.rpm, efiFuelFlow: m.fuelFlow, efiFuel: m.fuelConsumed, efiLoad: m.engineLoad, efiThrottle: m.throttlePosition,
    efiCylinderTemp: m.cylinderHeadTemperature, efiExhaustTemp: m.exhaustGasTemperature,
    efiIntakeTemp: m.intakeManifoldTemperature,
  })],
  [GeneratorStatus.MSG_ID, (m: GeneratorStatus) => ({
    generatorRpm: m.generatorSpeed, generatorVoltage: m.busVoltage, generatorCurrent: m.loadCurrent,
    generatorPower: m.powerGenerated, generatorTime: m.runtime,
  })],
  [NamedValueFloat.MSG_ID, (m: NamedValueFloat) => ({ [`named.${m.name}`]: m.value })],
] as [number, Read][])

/** How each message is read. */
export const MORE_READS: readonly [number, Read][] = [...READS]
