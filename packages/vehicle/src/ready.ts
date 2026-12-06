// When a vehicle can be calibrated. ArduPilot starts to boot when a link is made to a SITL (and a real board has just been
// powered): a calibration command sent while it still boots is not answered, and the vehicle then says nothing (no
// heartbeat) until it is restarted (the gyro calibration of the boot and the command meet). The vehicle says "AHRS: EKF3
// active" (or EKF2) in STATUSTEXT when it is up (about 3.5 s after the link in SITL); a ground station that connects to a
// vehicle that has been up for long never sees that text, so the uptime in ATTITUDE (time_boot_ms) says it as well. One
// rule, for every caller: `waitUntilUp`.
import { Attitude, type MavLinkConnection, type Received, StatusText } from '@flight-deck/mavlink'
import { type Target, from } from './operations'

/** How long a vehicle has been up (ms) when it is taken as up whether it said so or not: well past its boot. */
export const UP_AFTER_MS = 10_000

/** How `waitUntilUp` waits. */
export interface WaitUntilUpOptions {
  /** How long to wait (default 30 s). */
  timeoutMs?: number
  /** Ends the wait early (it then says false). */
  signal?: AbortSignal | null
  /** The uptime that counts as up (default `UP_AFTER_MS`). */
  minUptimeMs?: number
}

/**
 * Whether a message says a vehicle is up: its "AHRS: EKF3 active", or an ATTITUDE with an uptime of `minUptimeMs`.
 *
 * @param m the message
 * @param minUptimeMs the uptime that counts
 * @returns true when it does
 */
function upMessage(m: Received['message'], minUptimeMs: number): boolean {
  if (m instanceof StatusText) {
    return m.text.startsWith('AHRS: EKF') && m.text.endsWith(' active')
  }

  return m instanceof Attitude && m.timeBootMs >= minUptimeMs
}

/**
 * Waits until the vehicle can be calibrated. `conn.run()` must be running. The vehicle is asked for nothing: it must send
 * ATTITUDE (a vehicle that does not is waited for the text only).
 *
 * @param conn the connection
 * @param vehicle the vehicle
 * @param options how long to wait, a signal, and the uptime that counts as up
 * @returns true when it said it is up (or has been up for `minUptimeMs`), false when it did not in `timeoutMs` (or the
 * signal aborted)
 */
export async function waitUntilUp(conn: MavLinkConnection, vehicle: Target, options: WaitUntilUpOptions = {}): Promise<boolean> {
  const { timeoutMs, signal, minUptimeMs } = { timeoutMs: 30_000, signal: null, minUptimeMs: UP_AFTER_MS, ...options }
  const r = await conn.waitFor(x => from(x, vehicle) && upMessage(x.message, minUptimeMs), timeoutMs, signal)

  return r !== null
}
