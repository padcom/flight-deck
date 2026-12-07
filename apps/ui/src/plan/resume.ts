// A mission that is gone on with from an item, as Mission Planner's Resume Mission makes it: what was flown before is left out,
// but for the take off and what set something (the speed, the camera, a servo). Pure.
import type { MissionItem } from '@flight-deck/contract'

/** MAV_CMD: what takes off, what jumps, and the first and last that does something. */
const TAKEOFFS = new Set([22, 84])
const JUMP = 177
const [FIRST_DO, LAST_DO] = [176, 240]

/**
 * Whether an item that was flown before is kept.
 *
 * @param command its command
 * @returns true when it is
 */
function kept(command: number): boolean {
  return TAKEOFFS.has(command) || (command !== JUMP && command >= FIRST_DO && command <= LAST_DO)
}

/**
 * The mission from an item on.
 *
 * @param items the vehicle's mission (the first is its item 1)
 * @param from the number of the item
 * @returns the mission, or null when a jump in it leads to what is left out
 */
export function resumed(items: readonly MissionItem[], from: number): MissionItem[] | null {
  const numbers = items.map((_, i) => i + 1).filter(n => n >= from || kept(items[n - 1]!.command))
  const made = numbers.map(n => {
    const item = items[n - 1]!

    return item.command === JUMP ? { ...item, p1: numbers.indexOf(item.p1 ?? 0) + 1 } : item
  })

  return made.some(item => item.command === JUMP && item.p1 === 0) ? null : made
}
