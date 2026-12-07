// The arithmetic of the 3D map: 4×4 matrices, column by column as WebGL wants them. Places are east, north and up (m).

/** A matrix. */
export type Matrix = Float32Array

/** A vector: east, north, up. */
export type Vector = readonly [number, number, number]

/** How the camera looks at a place. */
export interface Camera {
  /** Which way it looks (° from north). */
  heading: number
  /** How far down (°). */
  tilt: number
  /** From how far (m). */
  distance: number
}

const RADIANS = Math.PI / 180

/**
 * The product of two matrices.
 *
 * @param a the one that is done last
 * @param b the one that is done first
 * @returns the product
 */
export function multiply(a: Matrix, b: Matrix): Matrix {
  return Float32Array.from({ length: 16 }, (_, i) => (
    [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + i % 4]! * b[Math.floor(i / 4) * 4 + k]!, 0)
  ))
}

/**
 * What makes far things small.
 *
 * @param aspect how much wider than high the picture is
 * @param near the nearest that is drawn (m)
 * @param far the farthest (m)
 * @returns the matrix
 */
export function perspective(aspect: number, near: number, far: number): Matrix {
  const scale = 1 / Math.tan(25 * RADIANS)
  const depth = near - far

  return Float32Array.of(
    scale / aspect, 0, 0, 0, 0, scale, 0, 0, 0, 0, (near + far) / depth, -1, 0, 0, 2 * near * far / depth, 0,
  )
}

/**
 * What moves the world in front of a camera.
 *
 * @param target what it looks at
 * @param camera how
 * @returns the matrix
 */
export function view(target: Vector, camera: Camera): Matrix {
  const [heading, tilt] = [camera.heading * RADIANS, camera.tilt * RADIANS]
  const [sinH, cosH, sinT, cosT] = [Math.sin(heading), Math.cos(heading), Math.sin(tilt), Math.cos(tilt)]
  const right: Vector = [cosH, -sinH, 0]
  const up: Vector = [sinH * sinT, cosH * sinT, cosT]
  const back: Vector = [-sinH * cosT, -cosH * cosT, sinT]
  const along = (axis: Vector): number => -(axis[0] * target[0] + axis[1] * target[1] + axis[2] * target[2])

  return Float32Array.from([
    ...[0, 1, 2].flatMap(i => [right[i]!, up[i]!, back[i]!, 0]), along(right), along(up), along(back) - camera.distance, 1,
  ])
}

/**
 * What draws the same, moved on the picture.
 *
 * @param matrix what draws it
 * @param x how far right (the picture is 2 wide)
 * @param y how far up (and 2 high)
 * @returns the matrix
 */
export function shifted(matrix: Matrix, x: number, y: number): Matrix {
  const by = [x, y, 0, 0]

  return matrix.map((value, i) => value + by[i % 4]! * matrix[i - i % 4 + 3]!)
}

/** How a vehicle is turned (°). */
export interface Turned {
  /** Right side down. */
  roll: number
  /** Nose up. */
  pitch: number
  /** The nose, from north. */
  yaw: number
}

/**
 * What puts a vehicle (drawn nose along x, right side along y, belly along z) at its place.
 *
 * @param at the place
 * @param turned how it is turned
 * @param size how large it is
 * @returns the matrix
 */
export function placed(at: Vector, turned: Turned, size: number): Matrix {
  const [roll, pitch, yaw] = [turned.roll * RADIANS, turned.pitch * RADIANS, turned.yaw * RADIANS]
  const [sr, cr, sp, cp, sy, cy] = [roll, pitch, yaw].flatMap(angle => [Math.sin(angle), Math.cos(angle)]) as
    [number, number, number, number, number, number]
  // (north, east, down of each axis)
  const nose = [cp * cy, cp * sy, -sp]
  const right = [sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, sr * cp]
  const belly = [cr * sp * cy + sr * sy, cr * sp * sy - sr * cy, cr * cp]

  return Float32Array.from([
    ...[nose, right, belly].flatMap(([north, east, down]) => [east! * size, north! * size, -down! * size, 0]), ...at, 1,
  ])
}

/**
 * Where a place is on the picture.
 *
 * @param matrix what draws it
 * @param at the place
 * @returns how far right and up (-1 to 1 of the picture), and how deep (less than 0 is behind)
 */
export function seen(matrix: Matrix, at: Vector): [x: number, y: number, depth: number] {
  const [x, y, , w] = [0, 1, 2, 3].map(row => (
    matrix[row]! * at[0] + matrix[row + 4]! * at[1] + matrix[row + 8]! * at[2] + matrix[row + 12]!
  )) as [number, number, number, number]

  return [x / w, y / w, w]
}
