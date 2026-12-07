// The squares of NASA's SRTM heights, a degree wide.

/** A height that isn't known. */
const VOID = -32_768

/** A place. */
export interface Place {
  /** Its latitude (°). */
  lat: number
  /** Its longitude (°). */
  lon: number
}

/**
 * The name of the square a place is in.
 *
 * @param place the place
 * @returns its name (`N46E007`)
 */
export function squareOf(place: Place): string {
  const [lat, lon] = [Math.floor(place.lat), Math.floor(place.lon)]
  const part = (n: number, letters: string, digits: number): string => (
    `${n < 0 ? letters[1] : letters[0]}${String(Math.abs(n)).padStart(digits, '0')}`
  )

  return `${part(lat, 'NS', 2)}${part(lon, 'EW', 3)}`
}

/**
 * The height at a place of a square, between the four nearest that are known.
 *
 * @param square the square's heights, row by row from the north-west
 * @param place the place
 * @returns the height (m), or null
 */
export function heightIn(square: Buffer, place: Place): number | null {
  const side = Math.round(Math.sqrt(square.length / 2))
  const [x, y] = [(place.lon - Math.floor(place.lon)) * (side - 1), (1 - (place.lat - Math.floor(place.lat))) * (side - 1)]
  const [x0, y0] = [Math.min(side - 2, Math.floor(x)), Math.min(side - 2, Math.floor(y))]
  const [fx, fy] = [x - x0, y - y0]
  const at = (dx: number, dy: number): number => square.readInt16BE(((y0 + dy) * side + x0 + dx) * 2)
  const four = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)]
  const shares = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]

  return four.includes(VOID) ? null : four.reduce((sum, height, i) => sum + height * shares[i]!, 0)
}
