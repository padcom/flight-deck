// Airspaces of OpenAir files.
import { expect, it } from 'vitest'
import { distanceBetween } from './geometry'
import { parseShapes } from './shapes'

/**
 * The airspaces of a file.
 *
 * @param lines its lines
 * @returns them
 */
function read(...lines: string[]) {
  return parseShapes('poland.txt', new TextEncoder().encode(lines.join('\r\n')))
}

it('reads the names, the floors and the corners', () => {
  const square = 'DP 52:00:00 N 021:00:00 E\nDP 52:06:00N 021:00:00E\nDP 52:06.5 N 21:30.25 E'
  const [a, b, c, d] = read(
    `* a file\nAC R\nAN EPR 12\nAL SFC\nAH 3000 ft\n${square}`,
    `\nAC CTR\nAN X\nAL 1000ft AGL\n${square}`,
    `AC D\nAL FL95\n${square}`,
    `AC P\nAL 1500 ft MSL\n${square}`,
    'AC Q\nAN too few\nDP 52:00:00 N 021:00:00 E',
  )
  expect(a).toMatchObject({ closed: true, name: 'EPR 12 · R', floor: 0, sea: false })
  expect(a!.points[2]).toEqual({ lat: 52.10833, lon: 21.50417 })
  expect([b!.floor, b!.sea, b!.name]).toEqual([304, false, 'X · CTR'])
  expect([d!.floor, d!.sea]).toEqual([457, true])
  expect([c!.floor, c!.sea, c!.name]).toEqual([2895, true, 'D'])
})

it('reads the circles and the arcs', () => {
  const centre = { lat: 52, lon: -21 }
  const at = 'AC R\nV X=52:00:00 N 021:00:00 W'
  const [circle, sector, arc, other] = read(
    `${at}\nDC 5`,
    `${at}\nDP 52:00:00 N 021:00:00 W\nDA 2,270,90`,
    `${at}\nV D=-\nDB 52:10:00 N 021:00:00 W, 52:00:00 N 021:16:15 W\nDP 52:00:00 N 021:00:00 W`,
    'AC R\nDC 5\nDB 52:10:00 N 021:00:00 W\nDP 52:10:00 N 021:00:00 W\nDP 52:11:00 N 021:00:00 W\nDP 52:10:00 N 021:10:00 W',
  )
  circle!.points.forEach(one => expect(Math.abs(distanceBetween(centre, one) - 9260)).toBeLessThan(30))
  expect(circle!.points).toHaveLength(36)
  // (from the west over the north to the east)
  expect(sector!.points.every(({ lat }) => lat >= 51.99999)).toBe(true)
  expect(arc!.points).toHaveLength(11)
  arc!.points.slice(0, -1).forEach(one => expect(Math.abs(distanceBetween(centre, one) - 18_553)).toBeLessThan(120))
  expect(other!.points).toHaveLength(3)
})
