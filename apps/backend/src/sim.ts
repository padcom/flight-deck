// The simulator as a link target (demo mode): a simulated ArduPilot Copter on the far end of a memory stream, in the
// backend itself (or several on one link). Opening it again replaces the one there was. It has the simulator's parameters
// and those of the calibration pages (the radio's RCn_MIN, MAX and TRIM and the channel map, the ESC calibration's), so
// they can be tried.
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
 * The parameters of the calibration pages: RC1 to RC8's range and trim (ArduPilot's defaults), the channel map (roll 1,
 * pitch 2, throttle 3, yaw 4), and the ESC calibration's and the motors' output.
 *
 * @returns the parameters
 */
export function calibrationSimParams(): SimParam[] {
  const i8 = MavParamType.INT8
  const r32 = MavParamType.REAL32
  const rc = Array.from({ length: RC_CHANNELS }, (_, i) => [
    param(`RC${i + 1}_MIN`, 1100), param(`RC${i + 1}_MAX`, 1900), param(`RC${i + 1}_TRIM`, 1500),
  ]).flat()

  return [
    ...rc,
    ...['ROLL', 'PITCH', 'THROTTLE', 'YAW'].map((axis, i) => param(`RCMAP_${axis}`, i + 1, i8)),
    param('ESC_CALIBRATION', 0, i8),
    param('MOT_PWM_TYPE', 0, i8),
    param('MOT_PWM_MIN', 1000),
    param('MOT_PWM_MAX', 2000),
    param('MOT_SPIN_ARM', 0.1, r32),
    param('MOT_SPIN_MIN', 0.15, r32),
    param('MOT_SPIN_MAX', 0.95, r32),
  ]
}

/**
 * The simulator's parameters: its own and the calibration pages'.
 *
 * @returns the parameters
 */
function simParams(): SimParam[] {
  return [...defaultSimParams(), ...calibrationSimParams()]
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
    running.sim = sim
    sim.start(tickMs)

    return Promise.resolve(ours)
  }
}
