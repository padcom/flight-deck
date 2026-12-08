// The simulator as a link target (demo mode): a simulated ArduPilot Copter on the far end of a memory stream, in the
// backend itself (or several on one link). Opening it again replaces the one there was. It has the simulator's parameters
// and those of the calibration pages (the radio's RCn_MIN, MAX and TRIM and the channel map), so they can be tried.
import type { LinkTarget } from '@flight-deck/contract'
import { type ByteStream, MavParamType, MemoryStream } from '@flight-deck/mavlink'
import { TypedParamValue } from '@flight-deck/vehicle'
import { type SimParam, SimulatedAutopilot, SimulatedFleet, defaultSimParams } from '@flight-deck/sim'

/** How often the simulator moves on and sends its telemetry (ms). */
export const SIM_TICK_MS = 100

/** The most simulated vehicles on one link. */
export const MAX_SIM_VEHICLES = 8

/** How many RC channels have parameters. */
const RC_CHANNELS = 8

/**
 * A parameter of the simulator.
 *
 * @param id its name
 * @param value its value
 * @param type its type (default INT16)
 * @returns the parameter
 */
function param(id: string, value: number, type: number = MavParamType.INT16): SimParam {
  return { id, value: type === MavParamType.REAL32 ? TypedParamValue.real(value, type) : TypedParamValue.int(value, type) }
}

/**
 * The parameters of the other Setup pages: four motors' outputs, two serial ports, a compass and an IMU.
 *
 * @returns the parameters
 */
function setupSimParams(): SimParam[] {
  const { INT8, INT32, REAL32 } = MavParamType
  const servo = [1, 2, 3, 4].map(n => [
    param(`SERVO${n}_FUNCTION`, 32 + n),
    param(`SERVO${n}_MIN`, 1000),
    param(`SERVO${n}_MAX`, 2000),
    param(`SERVO${n}_TRIM`, 1500),
    param(`SERVO${n}_REVERSED`, 0, INT8),
  ]).flat()
  const serial = [1, 2].map(n => [
    param(`SERIAL${n}_BAUD`, 57, INT32), param(`SERIAL${n}_PROTOCOL`, 2, INT8), param(`SERIAL${n}_OPTIONS`, 0, INT32),
  ]).flat()

  return [
    ...servo,
    ...serial,
    param('COMPASS_DEV_ID', 0x0A0E09, INT32),
    param('COMPASS_USE', 1, INT8),
    param('COMPASS_EXTERNAL', 1, INT8),
    param('COMPASS_ORIENT', 0, INT8),
    param('INS_ACC_ID', 0x2D000A, INT32),
    param('INS_GYRO_FILTER', 20),
    param('MOT_SPIN_ARM', 0.1, REAL32),
    param('MOT_SPIN_MIN', 0.15, REAL32),
    param('MOT_THST_EXPO', 0.65, REAL32),
  ]
}

/**
 * The parameters of the calibration pages: RC1 to RC8's range and trim (ArduPilot's defaults) and what they do (nothing),
 * and the channel map (roll 1, pitch 2, throttle 3, yaw 4).
 *
 * @returns the parameters
 */
export function calibrationSimParams(): SimParam[] {
  const i8 = MavParamType.INT8
  const rc = Array.from({ length: RC_CHANNELS }, (_, i) => [
    param(`RC${i + 1}_MIN`, 1100),
    param(`RC${i + 1}_MAX`, 1900),
    param(`RC${i + 1}_TRIM`, 1500),
    param(`RC${i + 1}_OPTION`, 0),
  ]).flat()

  return [
    ...rc,
    ...setupSimParams(),
    ...['ROLL', 'PITCH', 'THROTTLE', 'YAW'].map((axis, i) => param(`RCMAP_${axis}`, i + 1, i8)),
  ]
}

/**
 * The parameters of an OSD with one screen, for the Onboard OSD page.
 *
 * @returns the parameters
 */
function osdSimParams(): SimParam[] {
  const things: [string, number, number, number][] = [
    ['ALTITUDE', 1, 23, 8],
    ['BAT_VOLT', 1, 24, 1],
    ['FLTMODE', 1, 2, 8],
    ['HORIZON', 1, 11, 8],
    ['MESSAGE', 1, 2, 6],
    ['SATS', 0, 1, 3],
  ]
  const named = things.flatMap(([name, en, x, y]) => [[`${name}_EN`, en], [`${name}_X`, x], [`${name}_Y`, y]] as const)
  const all = [['OSD_TYPE', 1], ['OSD_FONT', 0], ['OSD_UNITS', 0], ['OSD1_ENABLE', 1]] as const

  return [...all, ...named.map(([name, value]) => [`OSD1_${name}`, value] as const)]
    .map(([id, value]) => ({ id, value: TypedParamValue.int(value, MavParamType.INT8) }))
}

/**
 * The simulator's parameters: its own and the calibration pages'.
 *
 * @returns the parameters
 */
function simParams(): SimParam[] {
  return [...defaultSimParams(), ...calibrationSimParams(), ...osdSimParams()]
}

/**
 * How many vehicles a target asks of the simulator.
 *
 * @param target the target (none: one vehicle)
 * @returns how many, 1 to MAX_SIM_VEHICLES
 */
function vehiclesOf(target?: LinkTarget): number {
  const asked = target?.kind === 'sim' ? target.vehicles ?? 1 : 1

  return Math.min(Math.max(1, Math.trunc(asked)), MAX_SIM_VEHICLES)
}

/**
 * The opener of the simulator's stream: one simulated vehicle on the far end of a memory stream, or several (`vehicles`,
 * systems 1, 2, …) behind a router (packages/sim's SimulatedFleet), as a swarm on one radio.
 *
 * @param tickMs how often the simulator ticks (ms)
 * @returns a function that starts a fresh simulator and gives the stream to it
 */
export function simOpener(tickMs = SIM_TICK_MS): (target?: LinkTarget) => Promise<ByteStream> {
  const running: { sim: { stop(): void } | null } = { sim: null }

  return target => {
    running.sim?.stop()
    const count = vehiclesOf(target)
    if (count > 1) {
      const fleet = new SimulatedFleet(count, simParams)
      running.sim = fleet
      fleet.start(tickMs)

      return Promise.resolve(fleet.stream())
    }
    const [ours, theirs] = MemoryStream.pair()
    const sim = new SimulatedAutopilot(theirs, simParams())
    sim.fsFiles.set('/APM/scripts/hello.lua', new TextEncoder().encode('gcs:send_text(6, "hello")\n'))
    running.sim = sim
    sim.start(tickMs)

    return Promise.resolve(ours)
  }
}
