// The user's points of interest, kept in this window's storage: Mission Planner's POIs, and its file of them.
import type { Ref } from 'vue'
import { injectable } from '../injectable'
import { type SettingsStorage, persisted } from '../settings'

/** A point of interest. */
export interface PointOfInterest {
  /** Its name. */
  name: string
  /** Where it is (°). */
  lat: number
  /** Where it is (°). */
  lon: number
}

/**
 * Whether something is a point of interest.
 *
 * @param one the thing
 * @returns true when it is
 */
function isPoint(one: unknown): one is PointOfInterest {
  const { name, lat, lon } = Object(one) as Record<string, unknown>

  return [typeof name === 'string', Math.abs(Number(lat)) <= 90, Math.abs(Number(lon)) <= 180].every(Boolean)
}

/**
 * Reads a file of points.
 *
 * @param text its text: a point a line, its latitude, longitude and name with tabs between
 * @returns the points
 */
export function readPoints(text: string): PointOfInterest[] {
  return text.split(/\r?\n/u).map(line => line.split('\t')).filter(parts => parts.length > 2)
    .map(([lat, lon, ...name]) => ({ name: name.join(' '), lat: Number.parseFloat(lat!), lon: Number.parseFloat(lon!) }))
    .filter(isPoint)
}

/**
 * Writes a file of points.
 *
 * @param points the points
 * @returns its text
 */
export function pointsText(points: readonly PointOfInterest[]): string {
  return points.map(({ name, lat, lon }) => `${lat}\t${lon}\t${name}\n`).join('')
}

/**
 * The points kept in the storage.
 *
 * @param storage the storage
 * @returns the points
 */
export function createPoints(storage: SettingsStorage): Ref<PointOfInterest[]> {
  return persisted<PointOfInterest[]>(storage, 'flight-deck:points', [], raw => (
    Array.isArray(raw) && raw.every(isPoint) ? raw : undefined
  ))
}

/** The points: what makes and provides them, what injects them, and their key. */
export const [providePoints, usePoints, POINTS] = injectable('points of interest', createPoints)
