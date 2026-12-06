// The simulator as a link target (demo mode): a simulated ArduPilot Copter on the far end of a memory stream, in the
// backend itself. Opening it again replaces the one there was.
import { type ByteStream, MemoryStream } from '@flight-deck/mavlink'
import { SimulatedAutopilot } from '@flight-deck/sim'

/** How often the simulator moves on and sends its telemetry (ms). */
export const SIM_TICK_MS = 100

/**
 * The opener of the simulator's stream.
 *
 * @param tickMs how often the simulator ticks (ms)
 * @returns a function that starts a fresh simulator and gives the stream to it
 */
export function simOpener(tickMs = SIM_TICK_MS): () => Promise<ByteStream> {
  const running: { sim: SimulatedAutopilot | null } = { sim: null }

  return () => {
    running.sim?.stop()
    const [ours, theirs] = MemoryStream.pair()
    running.sim = new SimulatedAutopilot(theirs)
    running.sim.start(tickMs)

    return Promise.resolve(ours)
  }
}
