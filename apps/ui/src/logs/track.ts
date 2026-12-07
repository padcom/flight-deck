// Where a vehicle was at a time of its log. Pure.

/** A place and when. */
interface Place {
  time: number
  lat: number
  lon: number
}

/**
 * The last place at or before a time.
 *
 * @param track the places, in order
 * @param time the time (s)
 * @returns which (-1 when there is none)
 */
export function placeAt(track: readonly Place[], time: number): number {
  let [low, high] = [0, track.length]
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const after = track[middle]!.time > time
    low = after ? low : middle + 1
    high = after ? middle : high
  }

  return low - 1
}

/**
 * Which way the vehicle went from a place to the next.
 *
 * @param track the places
 * @param i the place
 * @returns degrees clockwise from north
 */
export function headingAt(track: readonly Place[], i: number): number {
  const here = track[i]!
  const next = track[i + 1] ?? here
  const east = (next.lon - here.lon) * Math.cos(here.lat * Math.PI / 180)

  return (Math.atan2(east, next.lat - here.lat) * 180 / Math.PI + 360) % 360
}
