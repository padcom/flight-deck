// What the vehicles look like on the map: SVG paths about the origin, the nose up.

/** An arrow, for a vehicle of a kind that has no shape of its own. */
const ARROW = 'M0 -14 L9 11 L0 6 L-9 11 Z'

/**
 * A propeller's circle.
 *
 * @param x where its middle is
 * @param y how far down that is
 * @returns the path
 */
const rotor = (x: number, y: number): string => `M${x - 5} ${y} a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 Z`

/** The shapes, by kind. */
const SHAPES: Readonly<Record<string, string>> = {
  copter: `${rotor(-9, -9)} ${rotor(9, -9)} ${rotor(-9, 9)} ${rotor(9, 9)} M0 -13 L6 7 L0 4 L-6 7 Z`,
  heli: 'M0 -11 C5 -8 5 2 1.5 5 L1.5 11 L5 14 L-5 14 L-1.5 11 L-1.5 5 C-5 2 -5 -8 0 -11 Z M-13 -4 H13 V-2 H-13 Z',
  plane: 'M0 -14 L2 -9 L2 -4 L14 3 L14 6 L2 3 L1.5 9 L5 13 L-5 13 L-1.5 9 L-2 3 L-14 6 L-14 3 L-2 -4 L-2 -9 Z',
  rover: 'M-6 -8 L0 -14 L6 -8 L6 11 L-6 11 Z M-10 -7 H-7 V0 H-10 Z M7 -7 H10 V0 H7 Z M-10 4 H-7 V11 H-10 Z M7 4 H10 V11 H7 Z',
  sub: 'M0 -14 C6 -10 6 6 2 9 L6 14 L-6 14 L-2 9 C-6 6 -6 -10 0 -14 Z',
  blimp: 'M0 -14 C9 -9 9 5 3 9 L7 14 L-7 14 L-3 9 C-9 5 -9 -9 0 -14 Z',
  tracker: 'M0 -14 L3 -6 L11 -6 A12 12 0 0 1 -11 -6 L-3 -6 Z M-2 6 L2 6 L6 14 L-6 14 Z',
}

/**
 * The shape of a vehicle.
 *
 * @param kind its kind, when it is known
 * @returns the path
 */
export function vehicleShape(kind: string | undefined): string {
  return SHAPES[String(kind)] ?? ARROW
}
