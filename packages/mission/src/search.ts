// The patterns a place is searched in: the square that grows round it, and the sectors that cross it.
import { type Position, offsetPlace } from './geometry'

/** A square that grows. */
export interface SquareSearch {
  /** How far apart its lines are (m). */
  spacing: number
  /** How many legs it has. */
  legs: number
  /** Which way the first goes (degrees from north). */
  heading: number
  /** Whether it turns clockwise. */
  clockwise: boolean
}

/**
 * The places of a square that grows: each two legs a spacing longer.
 *
 * @param centre where it begins
 * @param search how
 * @returns the places
 */
export function squarePlaces(centre: Position, search: SquareSearch): Position[] {
  const turn = search.clockwise ? 90 : -90

  return Array.from({ length: search.legs }, (_, i) => i).reduce<Position[]>((places, i) => (
    [...places, offsetPlace(places.at(-1)!, (Math.floor(i / 2) + 1) * search.spacing, search.heading + i * turn)]
  ), [centre])
}

/** Sectors. */
export interface SectorSearch {
  /** How far out they go (m). */
  radius: number
  /** How many times the three are flown, each turned by half a sector. */
  rounds: number
  /** Which way the first leg goes (degrees from north). */
  heading: number
  /** Whether it turns clockwise. */
  clockwise: boolean
}

/** Where the rim is come to, one after the other: out, along the rim, and through the middle to the other side. */
const RIM = [0, 60, 240, 300, 120, 180] as const

/** How far the next round is turned (degrees). */
const TURNED = 30

/**
 * The places of a search in sectors.
 *
 * @param centre the middle
 * @param search how
 * @returns the places
 */
export function sectorPlaces(centre: Position, search: SectorSearch): Position[] {
  const way = search.clockwise ? 1 : -1
  const rounds = Array.from({ length: search.rounds }, (_, round) => [
    ...RIM.map(angle => offsetPlace(centre, search.radius, search.heading + way * (angle + round * TURNED))), centre,
  ])

  return [centre, ...rounds.flat()]
}
