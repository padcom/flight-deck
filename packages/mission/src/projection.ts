// The coordinates a shapefile is in, from the `.prj` file beside it: degrees, transverse Mercator (UTM and the national grids
// like it) and the Mercator of web maps. A datum other than WGS 84 is taken for it.
import { type Grid, fromGrid, northingOf } from './coordinates'
import type { Position } from './geometry'

/** What makes a place of two numbers: the first to the east. */
export type Projection = (x: number, y: number) => Position

/** The radius of the web maps' world (m). */
const WEB_RADIUS = 6378137

/**
 * A number of the file.
 *
 * @param prj the file
 * @param name its name
 * @param other what it is when it is not there
 * @returns the number
 */
function parameter(prj: string, name: string, other = 0): number {
  const found = new RegExp(`PARAMETER\\["${name}",\\s*(?<value>[-+\\d.eE]+)`, 'iu').exec(prj)

  return found === null ? other : Number(found.groups!.value)
}

/**
 * The transverse Mercator of a file.
 *
 * @param prj the file
 * @param unit how many metres its unit is
 * @returns the projection
 */
function transverse(prj: string, unit: number): Projection {
  const scale = parameter(prj, 'scale_factor', 1)
  const lat = parameter(prj, 'latitude_of_origin')
  const grid: Grid = {
    scale, lon: parameter(prj, 'central_meridian'), easting: parameter(prj, 'false_easting') * unit,
    northing: parameter(prj, 'false_northing') * unit - northingOf(lat) * scale,
  }

  return (x, y) => fromGrid(grid, x * unit, y * unit)
}

/**
 * The Mercator of web maps.
 *
 * @param x metres east
 * @param y metres north
 * @returns the place
 */
function web(x: number, y: number): Position {
  return { lat: Math.atan(Math.sinh(y / WEB_RADIUS)) * 180 / Math.PI, lon: x / WEB_RADIUS * 180 / Math.PI }
}

/** What reads each kind of projection. */
const KINDS: Readonly<Record<string, (prj: string, unit: number) => Projection>> = {
  transverse_mercator: transverse, gauss_kruger: transverse, mercator_auxiliary_sphere: () => web,
}

/**
 * The projection a `.prj` file says.
 *
 * @param prj the file
 * @returns the projection, or null for one that is not known
 */
export function projectionOf(prj: string): Projection | null {
  if (/^\s*GEOGCS/iu.test(prj)) {
    return (lon, lat) => ({ lat, lon })
  }
  const { name } = { name: '', .../PROJECTION\["(?<name>[^"]+)/iu.exec(prj)?.groups }
  const units = [...prj.matchAll(/UNIT\["[^"]+",\s*(?<metres>[-+\d.eE]+)/giu)].map(({ groups }) => Number(groups!.metres))
  const kind = KINDS[name.toLowerCase()]

  return kind ? kind(prj, units.at(-1)!) : null
}
