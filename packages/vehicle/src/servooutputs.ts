// The outputs of the autopilot's servo and motor ports, from SERVO_OUTPUT_RAW (ArduPilot:
// libraries/GCS_MAVLink/GCS_Common.cpp `send_servo_output_raw`: the pulse in µs of each output of a port of 8, 0 for an
// output that is not used; port 0 is MAIN, 1 AUX; a vehicle with more outputs sends the next port as another message):
// what the Motors page draws, and what a motor test is seen in.
import { type MavLinkConnection, type Received, ServoOutputRaw } from '@flight-deck/mavlink'
import { type Target, from } from './operations'

/** How many outputs a SERVO_OUTPUT_RAW carries (the 8 of the message and the 8 of its extension). */
export const SERVO_OUTPUTS = 16

/** One SERVO_OUTPUT_RAW. */
export interface ServoReading {
  /** Microseconds since the vehicle booted (the message's own, 32 bits: it wraps after about 71 minutes). */
  timeUsec: number
  /** The port: 0 MAIN, 1 AUX. */
  port: number
  /** The pulse of each of the 16 outputs of the port in µs; 0 where the output is not used. */
  pulses: number[]
}

/**
 * The reading `m` says: output i (0 to 15) of its port is `pulses[i]`.
 *
 * @param m the message
 * @returns the reading
 */
export function servoReadingOf(m: ServoOutputRaw): ServoReading {
  const pulses = [
    m.servo1Raw,
    m.servo2Raw,
    m.servo3Raw,
    m.servo4Raw,
    m.servo5Raw,
    m.servo6Raw,
    m.servo7Raw,
    m.servo8Raw,
    m.servo9Raw,
    m.servo10Raw,
    m.servo11Raw,
    m.servo12Raw,
    m.servo13Raw,
    m.servo14Raw,
    m.servo15Raw,
    m.servo16Raw,
  ]

  return { timeUsec: m.timeUsec, port: m.port, pulses }
}

/** Keeps the latest SERVO_OUTPUT_RAW of each port of a vehicle. `conn.run()` must be running; `stop()` ends it. */
export class ServoMonitor {
  /** The latest reading of each port heard, by port number (null: not heard). */
  readonly ports: (ServoReading | null)[] = []
  /** How many readings came. */
  count = 0
  private readonly listener: number

  /**
   * Starts listening.
   *
   * @param conn the connection
   * @param target the vehicle
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target) {
    this.listener = conn.on(r => this.heard(r))
  }

  /**
   * Takes a SERVO_OUTPUT_RAW from the vehicle.
   *
   * @param r a message
   */
  private heard(r: Received): void {
    const m = r.message
    if (m instanceof ServoOutputRaw && from(r, this.target)) {
      const reading = servoReadingOf(m)
      while (this.ports.length <= reading.port) {
        this.ports.push(null)
      }
      this.ports[reading.port] = reading
      this.count += 1
    }
  }

  /**
   * The latest pulse (µs) of an output of a port.
   *
   * @param port the port
   * @param output the output (1 based)
   * @returns the pulse, or 0 when it was not heard or the output is not used
   */
  pulse(port: number, output: number): number {
    // Outside the 16 outputs, or a port not heard: undefined, so 0.
    return this.ports[port]?.pulses[output - 1] ?? 0
  }

  /** Stops listening. */
  stop(): void {
    this.conn.off(this.listener)
  }
}
