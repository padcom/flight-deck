// Vectors between the vehicle's axes (forward, right, down) and the Earth's (north, east, down), by its attitude in degrees.

/** Three numbers. */
export type Triple = [number, number, number]

/**
 * How the axes of a vehicle lie: the columns are its forward, right and down, the rows north, east and down.
 *
 * @param attitude its roll, pitch and yaw (degrees)
 * @returns the rows
 */
function rows(attitude: Triple): [Triple, Triple, Triple] {
  const [roll, pitch, yaw] = attitude.map(a => a * Math.PI / 180) as Triple
  const [sr, cr, sp, cp] = [Math.sin(roll), Math.cos(roll), Math.sin(pitch), Math.cos(pitch)]
  const [sy, cy] = [Math.sin(yaw), Math.cos(yaw)]

  return [
    [cp * cy, sr * sp * cy - cr * sy, cr * sp * cy + sr * sy],
    [cp * sy, sr * sp * sy + cr * cy, cr * sp * sy - sr * cy],
    [-sp, sr * cp, cr * cp],
  ]
}

const dot = (a: Triple, b: Triple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/**
 * A vector along a vehicle's axes.
 *
 * @param earth the vector along the Earth's
 * @param attitude the vehicle's roll, pitch and yaw (degrees)
 * @returns the vector
 */
export function toBody(earth: Triple, attitude: Triple): Triple {
  const [n, e, d] = rows(attitude)

  return [0, 1, 2].map(i => dot([n[i]!, e[i]!, d[i]!], earth)) as Triple
}

/**
 * A vector along the Earth's axes.
 *
 * @param body the vector along the vehicle's
 * @param attitude the vehicle's roll, pitch and yaw (degrees)
 * @returns the vector
 */
export function toEarth(body: Triple, attitude: Triple): Triple {
  return rows(attitude).map(row => dot(row, body)) as Triple
}

/**
 * The heading a compass gives.
 *
 * @param field the field it measures
 * @param roll the vehicle's roll (degrees)
 * @param pitch its pitch
 * @returns degrees from magnetic north
 */
export function compassYaw(field: Triple, roll: number, pitch: number): number {
  const [north, east] = toEarth(field, [roll, pitch, 0])

  return (Math.atan2(-east, north) * 180 / Math.PI + 360) % 360
}
