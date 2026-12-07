// What the maps ask of servers besides tiles: where a place is by its name (OpenStreetMap's Nominatim), and which maps a WMS or
// WMTS server has.
import type { FoundPlace, ServiceLayer } from '@flight-deck/contract'

/** Where places are looked up. */
const PLACES = 'https://nominatim.openstreetmap.org/search'

/** How long a server may take (ms). */
const TIMEOUT_MS = 30_000

/** The scale of zoom 0 of a web map, as a WMTS counts it. */
const SCALE_0 = 559_082_264.03

/** How the servers are asked. */
export interface MapServicesOptions {
  /** What the servers are told of us. */
  userAgent: string
  /** Asks a server (default: Node's fetch). */
  fetch?: typeof fetch | undefined
}

/**
 * A text of an XML file as it is meant.
 *
 * @param text the text
 * @returns the text without its entities
 */
function plain(text: string): string {
  return text.trim().replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')
}

/**
 * The text of the first element of a name.
 *
 * @param xml the XML
 * @param name the name, without its prefix
 * @returns the text ('' when there is none)
 */
function textOf(xml: string, name: string): string {
  const found = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>(?<text>[^<]*)</`, 'u').exec(xml)

  return found === null ? '' : plain(found.groups!.text!)
}

/**
 * The elements of a name that hold others.
 *
 * @param xml the XML
 * @param name the name, without its prefix
 * @returns what each holds
 */
function blocksOf(xml: string, name: string): string[] {
  const pattern = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>(?<within>\\s*<.*?)</(?:\\w+:)?${name}>`, 'gsu')

  return [...xml.matchAll(pattern)].map(({ groups }) => groups!.within!)
}

/**
 * An address without its query, ready for another.
 *
 * @param url the address
 * @returns the beginning of the new one
 */
function baseOf(url: string): string {
  return `${url.replace(/\?.*$/su, '')}?`
}

/**
 * The layers of a WMS.
 *
 * @param xml what it says of itself
 * @param url its address
 * @returns the layers
 */
function wmsLayers(xml: string, url: string): ServiceLayer[] {
  const named = /<Layer\b[^>]*>\s*<Name>(?<name>[^<]+)<\/Name>\s*<Title>(?<title>[^<]*)/gu
  const query = 'SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&STYLES=&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&FORMAT=image/png'

  return [...xml.matchAll(named)].map(({ groups }) => ({
    name: plain(groups!.title!),
    template: `${baseOf(url)}${query}&LAYERS=${encodeURIComponent(plain(groups!.name!))}&BBOX={bbox}`,
  }))
}

/** The zooms of a WMTS that are those of the web maps. */
interface Zooms {
  /** Their name. */
  name: string
  /** What is before the number of a zoom. */
  prefix: string
}

/**
 * The zooms of a WMTS, if they are those of the web maps.
 *
 * @param set what it says of a set of zooms
 * @returns the zooms, or none
 */
function zoomsOf(set: string): Zooms[] {
  const first = textOf(blocksOf(set, 'TileMatrix').join(''), 'Identifier')
  const { prefix, number } = /^(?<prefix>.*?)(?<number>\d*)$/su.exec(first)!.groups as Record<'prefix' | 'number', string>
  const zoom = Math.round(Math.log2(SCALE_0 / Number(textOf(set, 'ScaleDenominator'))))
  const web = [/3857|900913/u.test(textOf(set, 'SupportedCRS')), number === String(zoom)].every(Boolean)

  return web ? [{ name: textOf(set, 'Identifier'), prefix }] : []
}

/** How a WMTS is asked for a tile, unless it says how. */
const TILE_QUERY = 'SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER={Layer}&STYLE={Style}&TILEMATRIXSET={TileMatrixSet}'
  + '&TILEMATRIX={TileMatrix}&TILEROW={TileRow}&TILECOL={TileCol}&FORMAT={Format}'

/**
 * The address of a WMTS layer's tiles.
 *
 * @param layer what it says of the layer
 * @param zooms its zooms
 * @param url its address
 * @returns the address
 */
function tilesOf(layer: string, zooms: Zooms, url: string): string {
  const { template } = {
    template: baseOf(url) + TILE_QUERY, .../<ResourceURL\b[^>]*template="(?<template>[^"]+)"/u.exec(layer)?.groups,
  }
  // (its styles have an identifier too)
  const id = textOf(layer.replaceAll(/<Style\b.*?<\/Style>/gsu, ''), 'Identifier')
  const values: Record<string, string> = {
    Layer: id, Style: textOf(blocksOf(layer, 'Style').join(''), 'Identifier'), TileMatrixSet: zooms.name,
    TileMatrix: `${zooms.prefix}{z}`, TileRow: '{y}', TileCol: '{x}', Format: textOf(layer, 'Format'),
  }

  return plain(template).replaceAll(/\{(?<name>\w+)\}/gu, (whole, name: string) => values[name] ?? whole)
}

/**
 * A layer of a WMTS.
 *
 * @param layer what it says of it
 * @param all the zooms there are
 * @param url its address
 * @returns the layer, or none when it has no zooms of the web maps
 */
function wmtsLayer(layer: string, all: readonly Zooms[], url: string): ServiceLayer[] {
  const links = blocksOf(layer, 'TileMatrixSetLink').map(link => textOf(link, 'TileMatrixSet'))
  const zooms = all.find(({ name }) => links.includes(name))

  return zooms === undefined ? [] : [{ name: textOf(layer, 'Title'), template: tilesOf(layer, zooms, url) }]
}

/**
 * The layers a server says it has.
 *
 * @param xml what it says of itself
 * @param url its address
 * @returns the layers that can be a map
 */
export function layersOf(xml: string, url: string): ServiceLayer[] {
  if (!xml.includes('TileMatrixSet')) {
    return wmsLayers(xml, url)
  }
  const zooms = blocksOf(xml.replaceAll(/<(?:\w+:)?Layer\b.*?<\/(?:\w+:)?Layer>/gsu, ''), 'TileMatrixSet').flatMap(zoomsOf)

  return blocksOf(xml, 'Layer').flatMap(layer => wmtsLayer(layer, zooms, url))
}

/**
 * Where a server says what it has.
 *
 * @param url its address, as the user gave it
 * @returns the address to ask
 */
function capabilities(url: string): string {
  const kind = /wmts/iu.test(url) ? 'WMTS' : 'WMS'

  return /request=getcapabilities|\.xml$/iu.test(url) ? url : `${baseOf(url)}SERVICE=${kind}&REQUEST=GetCapabilities`
}

/** The services. */
export class MapServices {
  /**
   * The services.
   *
   * @param options how the servers are asked
   */
  constructor(private readonly options: MapServicesOptions) {}

  /**
   * Where a place is.
   *
   * @param name its name
   * @returns the places of that name, the likeliest first (none when the server doesn't answer)
   */
  async find(name: string): Promise<FoundPlace[]> {
    const text = await this.ask(`${PLACES}?${new URLSearchParams({ format: 'jsonv2', limit: '5', q: name }).toString()}`)
    try {
      const found = JSON.parse(text) as { display_name: string, lat: string, lon: string }[]

      return found.map(one => ({ name: one.display_name, lat: Number(one.lat), lon: Number(one.lon) }))
    } catch {
      return []
    }
  }

  /**
   * The maps of a server.
   *
   * @param url its address
   * @returns the maps (none when it doesn't answer)
   */
  async layers(url: string): Promise<ServiceLayer[]> {
    return /^https?:\/\//u.test(url) ? layersOf(await this.ask(capabilities(url)), url) : []
  }

  /**
   * Asks a server.
   *
   * @param url the address
   * @returns what it says ('' when it doesn't)
   */
  private async ask(url: string): Promise<string> {
    try {
      const response = await (this.options.fetch ?? fetch)(url, {
        headers: { 'user-agent': this.options.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      return response.ok ? await response.text() : ''
    } catch {
      return ''
    }
  }
}
