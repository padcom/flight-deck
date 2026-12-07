// The places of RTK bases that the user saved, in this window's storage.
import type { Ref } from 'vue'
import { type SettingReader, persisted } from '../settings'

/** A place of a base (the height in metres above the ellipsoid). */
export interface SavedBase {
  /**
   *
   */
  name: string
  /**
   *
   */
  lat: number
  /**
   *
   */
  lon: number
  /**
   *
   */
  alt: number
}

/**
 * Whether a stored value is a place.
 *
 * @param raw the value
 * @returns true when it is
 */
function isBase(raw: unknown): raw is SavedBase {
  const { name, lat, lon, alt } = Object(raw) as Record<string, unknown>

  return typeof name === 'string' && [lat, lon, alt].every(value => Number.isFinite(value))
}

/**
 * Reads the places.
 *
 * @param raw the stored value
 * @returns them, or undefined when they are none
 */
const readBases: SettingReader<SavedBase[]> = raw => (Array.isArray(raw) ? raw.filter(one => isBase(one)) : undefined)

/**
 * The places saved.
 *
 * @returns them
 */
export function savedBases(): Ref<SavedBase[]> {
  return persisted<SavedBase[]>(localStorage, 'flight-deck:rtk-bases', [], readBases)
}
