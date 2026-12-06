import type { VehicleState } from '@flight-deck/contract'
import { emptyState } from '@flight-deck/vehicle'

/**
 * A vehicle's state, of which nothing else is known.
 *
 * @param armed whether it is armed
 * @returns the state
 */
export function unknownState(armed = false): VehicleState {
  const heartbeat = { type: 2, autopilot: 3, mode: 0, modeName: 'STABILIZE', armed, systemStatus: 4, at: 0 }

  return { ...emptyState(), heartbeat }
}
