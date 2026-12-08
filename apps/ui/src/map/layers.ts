// Layers of the user's own over the maps: the shapes of files (KML and the like), kept in this window's storage. Zones not to fly
// in are layers that are drawn as such.
import type { Shape } from '@flight-deck/mission'
import type { Ref } from 'vue'
import { injectable } from '../injectable'
import { type SettingsStorage, persisted } from '../settings'

/** A layer. */
export interface MapLayer {
  /** The file's name. */
  name: string
  /** Whether it is of zones not to fly in. */
  noFly: boolean
  /** Whether it is of airspaces. */
  airspace?: boolean
  /** Where it is on the web, when it is followed. */
  address?: string
  /** Its shapes. */
  shapes: Shape[]
}

/**
 * Whether something is a layer.
 *
 * @param one the thing
 * @returns true when it is
 */
function isLayer(one: unknown): one is MapLayer {
  const { name, shapes } = Object(one) as Record<string, unknown>

  return typeof name === 'string' && Array.isArray(shapes)
}

/**
 * The layers kept in the storage.
 *
 * @param storage the storage
 * @returns the layers
 */
export function createLayers(storage: SettingsStorage): Ref<MapLayer[]> {
  return persisted<MapLayer[]>(storage, 'flight-deck:layers', [], raw => (
    Array.isArray(raw) && raw.every(isLayer) ? raw : undefined
  ))
}

/** The layers: what makes and provides them, what injects them, and their key. */
export const [provideLayers, useLayers, LAYERS] = injectable('map layers', createLayers)
