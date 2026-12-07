// Layers of the web: KML and KMZ files at an address, which are read again every minute.
import { type Shape, ShapeFileError, parseShapes } from '@flight-deck/mission'
import { useIntervalFn } from '@vueuse/core'
import type { Ref } from 'vue'
import { unzipped } from '../kmz'
import type { MapLayer } from './layers'

/** How often they are read (ms). */
const EVERY_MS = 60_000

/** Fetches a file. */
export type Fetch = (url: string) => Promise<Uint8Array | null>

/** The files a KML file says are parts of it. */
const LINKS = /<NetworkLink>.*?<href>\s*(?<href>https?:[^<\s]+)\s*<\/href>/gsu

/**
 * The files of an address.
 *
 * @param fetched gets a file
 * @param url the address
 * @returns the KML files
 */
async function kmlsOf(fetched: Fetch, url: string): Promise<string[]> {
  const data = await fetched(url)
  if (data === null) {
    return []
  }
  const zipped = data[0] === 0x50 && data[1] === 0x4B
  const files = await unzipped({ name: zipped ? 'file.kmz' : 'file.kml', data })

  return files.map(file => new TextDecoder().decode(file.data))
}

/**
 * The shapes of a KML file.
 *
 * @param kml the file
 * @returns the shapes
 */
function shapesIn(kml: string): Shape[] {
  try {
    return parseShapes('file.kml', new TextEncoder().encode(kml))
  } catch (error) {
    if (error instanceof ShapeFileError) {
      return []
    }
    throw error
  }
}

/**
 * The shapes at an address, and at those its file names.
 *
 * @param fetched gets a file
 * @param url the address
 * @returns the shapes (none: there are none, or they can't be had)
 */
export async function webShapes(fetched: Fetch, url: string): Promise<Shape[]> {
  const own = await kmlsOf(fetched, url)
  const links = own.flatMap(kml => [...kml.matchAll(LINKS)].map(({ groups }) => groups!.href!.replaceAll('&amp;', '&')))
  const parts = await Promise.all(links.map(link => kmlsOf(fetched, link)))

  return [...own, ...parts.flat()].flatMap(shapesIn)
}

/**
 * Reads the layers of the web again and again, the first time at once.
 *
 * @param layers the layers
 * @param fetched gets a file
 */
export function followWebLayers(layers: Ref<MapLayer[]>, fetched: Fetch): void {
  useIntervalFn(() => layers.value.flatMap(({ address }) => address ?? []).forEach(async address => {
    const shapes = await webShapes(fetched, address)
    // (what can't be had now is shown as it was)
    const take = (layer: MapLayer): MapLayer => (layer.address === address && shapes.length > 0 ? { ...layer, shapes } : layer)
    layers.value = layers.value.map(take)
  }), EVERY_MS, { immediateCallback: true })
}
