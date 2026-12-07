// The order of the GPS receivers on the CAN bus (Mission Planner's CAN GPS Order). Pure.

/** A receiver on the bus. */
export interface CanGps {
  /** Its node. */
  node: number
  /** The place it is to have always (GPS1_CAN_OVRIDE, GPS2_CAN_OVRIDE); null when it has none. */
  place: 1 | 2 | null
  /** The place it was found at; null when it was not. */
  found: 1 | 2 | null
}

/**
 * The receivers there are: those with a place, then the others that were found.
 *
 * @param valueOf the vehicle's parameters
 * @returns them
 */
export function canGpses(valueOf: (name: string) => number | undefined): CanGps[] {
  const at = (names: readonly string[]): number => names.map(valueOf).find(value => value !== undefined) ?? 0
  const places = [at(['GPS1_CAN_OVRIDE']), at(['GPS2_CAN_OVRIDE'])]
  const found = [at(['GPS1_CAN_NODEID', 'GPS_CAN_NODEID1']), at(['GPS2_CAN_NODEID', 'GPS_CAN_NODEID2'])]
  const nodes = [...new Set([...places, ...found])].filter(node => node !== 0)
  const among = (list: readonly number[], node: number): 1 | 2 | null => ([1, 2] as const).find(n => list[n - 1] === node) ?? null

  return nodes.map(node => ({ node, place: among(places, node), found: among(found, node) }))
}
