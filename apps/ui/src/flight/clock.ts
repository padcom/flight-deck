// How often the time on the screen moves (VueUse's useTimestamp): what makes a value that has stopped coming turn stale (ages are
// worked out from it), with no change of the vehicle's state.
import { type Pausable, useIntervalFn } from '@vueuse/core'

/**
 * Runs something every second while the component that asks for it is there.
 *
 * @param run what
 * @returns what pauses it
 */
export function everySecond(run: () => void): Pausable {
  return useIntervalFn(run, 1000)
}
