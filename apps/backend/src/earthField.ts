// The Earth's magnetic field, from ArduPilot's tables of it (AP_Declination, made of the IGRF): every ten degrees, what is
// between them taken from the four around it. And the functions of a log's expressions that use it.
import { type MoreFunctions, toBody } from '@flight-deck/logs'
import tables from './earthField.json'

/** The degrees between a table's values. */
const STEP = 10

/** A vector: north, east and down. */
export type Vector = [north: number, east: number, down: number]

/**
 * A table's value at a place.
 *
 * @param table the table: rows from the south pole, columns from 180° west
 * @param lat the latitude
 * @param lon the longitude
 * @returns the value
 */
function at(table: readonly (readonly number[])[], lat: number, lon: number): number {
  const [y, x] = [(lat + 90) / STEP, (lon + 180) / STEP]
  const [row, column] = [Math.min(table.length - 2, Math.max(0, Math.floor(y))), Math.min(35, Math.max(0, Math.floor(x)))]
  const across = (one: readonly number[]): number => one[column]! + (one[column + 1]! - one[column]!) * (x - column)
  const [south, north] = [across(table[row]!), across(table[row + 1]!)]

  return south + (north - south) * (y - row)
}

/**
 * How far magnetic north is east of true north.
 *
 * @param lat the latitude
 * @param lon the longitude
 * @returns degrees; NaN for no place
 */
export function declination(lat: number, lon: number): number {
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? at(tables.declination, lat, lon) : Number.NaN
}

/**
 * The field at a place.
 *
 * @param lat the latitude
 * @param lon the longitude
 * @returns gauss; NaN for no place
 */
export function earthField(lat: number, lon: number): Vector {
  const turned = declination(lat, lon) * Math.PI / 180
  if (Number.isNaN(turned)) {
    return [Number.NaN, Number.NaN, Number.NaN]
  }
  const [dip, strength] = [at(tables.inclination, lat, lon) * Math.PI / 180, at(tables.intensity, lat, lon)]
  const flat = strength * Math.cos(dip)

  return [flat * Math.cos(turned), flat * Math.sin(turned), strength * Math.sin(dip)]
}

/**
 * What a compass should measure, along an axis.
 *
 * @param axis the axis (0 forward, 1 right, 2 down)
 * @returns a function of the place and the attitude (degrees)
 */
function expected(axis: 0 | 1 | 2) {
  return (lat: number, lon: number, ...attitude: number[]): number => (
    toBody(earthField(lat, lon), attitude as [number, number, number])[axis]
  )
}

/** The functions of expressions. */
export const FIELD_FUNCTIONS: MoreFunctions = {
  declination: [2, declination as (...args: number[]) => number],
  fieldNorth: [2, (lat, lon) => earthField(lat!, lon!)[0]],
  fieldEast: [2, (lat, lon) => earthField(lat!, lon!)[1]],
  fieldDown: [2, (lat, lon) => earthField(lat!, lon!)[2]],
  expectedX: [5, expected(0) as (...args: number[]) => number],
  expectedY: [5, expected(1) as (...args: number[]) => number],
  expectedZ: [5, expected(2) as (...args: number[]) => number],
}
