// Polygons and lines from the files other programs make: KML, GPX, GeoJSON, DXF, ESRI shapefiles, and Mission Planner's polygon
// files. All in degrees (WGS 84), or
// in what the file beside it says; a drawing that has numbers that are no degrees is taken for UTM.
import { fromUtm, toUtm } from './coordinates'
import type { Position } from './geometry'
import { type Projection, projectionOf } from './projection'

/** A shape of a file. */
export interface Shape {
  /** Whether it goes round something. */
  closed: boolean
  /** Its points. */
  points: ShapePoint[]
  /** Whether it is no shape, but all the single points of the file. */
  loose?: boolean
  /** Whether its heights are above the sea. */
  absolute?: boolean
}

/** A point of a shape. */
export interface ShapePoint extends Position {
  /** Its height (m), when the file gives one that is not 0. */
  alt?: number
}

/** A file that has no shapes, or not in degrees. */
export class ShapeFileError extends Error {}

/** A pair of numbers, longitude first, as most of these files have them; the height may be the third. */
type Pair = readonly (number | undefined)[]

/**
 * A place.
 *
 * @param pair the longitude and the latitude
 * @returns the place
 */
function placeOf(pair: Pair): ShapePoint {
  const [lon, lat, alt] = pair
  if (!(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180)) {
    throw new ShapeFileError('not degrees')
  }

  return { lat: Number(lat), lon: Number(lon), ...Number(alt) ? { alt: Number(alt) } : {} }
}

/**
 * Whether two places are the same.
 *
 * @param a one
 * @param b the other
 * @returns true when they are
 */
function same(a: Position | undefined, b: Position | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * A shape through places; the last one is left out when it is the first again.
 *
 * @param pairs the longitudes and latitudes
 * @param closed whether it goes round something (a line of more than three places that ends where it began does too)
 * @returns the shape
 */
function shapeOf(pairs: readonly Pair[], closed: boolean): Shape {
  const points = pairs.map(placeOf)
  if (points.length < 2 || !same(points[0], points.at(-1))) {
    return { closed, points }
  }

  return { closed: closed || points.length > 3, points: points.slice(0, -1) }
}

/** The beginning of a KML tag's name, and the geometries. */
const TAG = '(?:\\w+:)?'
const KML_KINDS = 'Polygon|LineString|LinearRing|Point'

/**
 * The single points of a file, as one.
 *
 * @param points the points, each a shape
 * @returns none or one shape
 */
function looseOf(points: readonly Shape[]): Shape[] {
  const absolute = points.some(point => point.absolute) ? { absolute: true } : {}

  return points.length === 0 ? [] : [{ closed: false, points: points.flatMap(point => point.points), loose: true, ...absolute }]
}

/**
 * The shapes of a KML file: its polygons (their outsides) and lines.
 *
 * @param text the file
 * @returns the shapes
 */
function fromKml(text: string): Shape[] {
  const geometry = new RegExp(`<${TAG}(?<kind>${KML_KINDS})\\b(?<mode>.*?)<${TAG}coordinates\\s*>(?<list>[^<]*)<`, 'gsu')
  const found = [...text.matchAll(geometry)].map(({ groups }) => {
    const pairs = groups!.list!.trim().split(/\s+/u).map(one => one.split(',').map(Number))
    const kind = groups!.kind!
    const absolute = groups!.mode!.includes('>absolute<') ? { absolute: true } : {}

    return { kind, shape: { ...shapeOf(pairs, kind.startsWith('Poly') || kind === 'LinearRing'), ...absolute } }
  })
  const of = (points: boolean): Shape[] => found.filter(({ kind }) => (kind === 'Point') === points).map(({ shape }) => shape)

  return [...of(false), ...looseOf(of(true))]
}

/**
 * The line of a GPX file: its route or track points in order.
 *
 * @param text the file
 * @returns the shape
 */
function fromGpx(text: string): Shape[] {
  const pairs = [...text.matchAll(/<(?:trkpt|rtept|wpt)\b(?<attributes>[^>]*)>/gu)].map(({ groups }) => {
    const number = (name: string): number => {
      const attribute = new RegExp(`\\b${name}\\s*=\\s*["'](?<value>[^"']*)`, 'u').exec(groups!.attributes!)

      return Number(attribute?.groups?.value)
    }

    return [number('lon'), number('lat')]
  })

  return [shapeOf(pairs, false)]
}

/** A GeoJSON thing, as far as it is looked into. */
interface Geo {
  type?: string
  coordinates?: unknown
  features?: Geo[]
  geometries?: Geo[]
  geometry?: Geo | null
}

/** The shapes of each kind of GeoJSON geometry. */
const GEOMETRIES: Readonly<Record<string, (coordinates: never) => Shape[]>> = {
  Polygon: (rings: Pair[][]) => [shapeOf(rings[0]!, true)],
  MultiPolygon: (polygons: Pair[][][]) => polygons.map(rings => shapeOf(rings[0]!, true)),
  LineString: (line: Pair[]) => [shapeOf(line, false)],
  MultiLineString: (lines: Pair[][]) => lines.map(line => shapeOf(line, false)),
}

/**
 * What is within a GeoJSON thing.
 *
 * @param geo the thing
 * @returns the things within
 */
function within(geo: Geo): Geo[] {
  return [geo.features, geo.geometries, geo.geometry].flat().filter(one => one !== undefined && one !== null)
}

/**
 * The shapes of a GeoJSON thing.
 *
 * @param geo the thing
 * @returns the shapes
 */
function fromGeo(geo: Geo): Shape[] {
  const own = GEOMETRIES[String(geo.type)]

  return own === undefined ? within(geo).flatMap(fromGeo) : own(geo.coordinates as never)
}

/**
 * The points of a GeoJSON thing.
 *
 * @param geo the thing
 * @returns the points, each a shape
 */
function pointsIn(geo: Geo): Shape[] {
  return geo.type === 'Point' ? [shapeOf([geo.coordinates as Pair], false)] : within(geo).flatMap(pointsIn)
}

/**
 * The shapes of a GeoJSON file.
 *
 * @param text the file
 * @returns the shapes
 */
function fromGeoJson(text: string): Shape[] {
  const geo = JSON.parse(text) as Geo

  return [...fromGeo(geo), ...looseOf(pointsIn(geo))]
}

/**
 * The entities of a DXF file that are lines: each its name, and its groups (code and value) up to the next.
 *
 * @param text the file
 * @returns the entities
 */
function entitiesOf(text: string): { name: string, groups: [number, string][] }[] {
  const lines = text.split(/\r?\n/u).map(line => line.trim())
  const entities: { name: string, groups: [number, string][] }[] = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const [code, value] = [Number(lines[i]), lines[i + 1]!]
    if (code === 0) {
      entities.push({ name: value, groups: [] })
    } else {
      entities.at(-1)?.groups.push([code, value])
    }
  }

  return entities
}

/**
 * The points of an entity: its groups 10 and 20, and 11 and 21.
 *
 * @param groups its groups
 * @returns the points
 */
function dxfPoints(groups: readonly [number, string][]): Pair[] {
  const of = (code: number): number[] => groups.filter(([one]) => one === code).map(([, value]) => Number(value))
  const [x, y] = [[...of(10), ...of(11)], [...of(20), ...of(21)]]

  return x.map((lon, i) => [lon, y[i]])
}

/** A shape of a drawing as it is read. */
interface Drawn {
  closed: boolean
  pairs: Pair[]
}

/** The shape each entity begins. */
const BEGINS: Readonly<Record<string, (groups: [number, string][]) => Pair[]>> = {
  LWPOLYLINE: dxfPoints, LINE: dxfPoints, POLYLINE: () => [],
}

/**
 * Whether an entity's flags (group 70) say that it is closed.
 *
 * @param groups its groups
 * @returns true when they do
 */
function isClosed(groups: readonly [number, string][]): boolean {
  return groups.some(([code, value]) => code === 70 && Number(value) % 2 === 1)
}

/**
 * The shapes of a DXF drawing: its polylines and lines.
 *
 * @param text the file
 * @param project what makes a place of numbers that are no degrees
 * @returns the shapes
 */
function fromDxf(text: string, project: Projection): Shape[] {
  const shapes: Drawn[] = []
  for (const { name, groups } of entitiesOf(text)) {
    const begin = BEGINS[name]
    if (begin !== undefined) {
      shapes.push({ closed: isClosed(groups), pairs: begin(groups) })
    } else {
      shapes.slice(-1).forEach(last => last.pairs.push(...name === 'VERTEX' ? dxfPoints(groups) : []))
    }
  }

  const all = shapes.flatMap(({ pairs }) => pairs)
  const degrees = all.every(([x, y]) => Math.abs(Number(x)) <= 180 && Math.abs(Number(y)) <= 90)
  const place = ([x, y]: Pair): Pair => {
    const { lat, lon } = project(Number(x), Number(y))

    return [lon, lat]
  }

  return shapes.map(({ closed, pairs }) => shapeOf(degrees ? pairs : pairs.map(place), closed))
}

/**
 * The polygon of Mission Planner's polygon file: a latitude and a longitude to the line.
 *
 * @param text the file
 * @returns the shape
 */
function fromPoly(text: string): Shape[] {
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '' && !line.startsWith('#'))

  return [shapeOf(lines.map(line => line.split(/[\s,]+/u).map(Number).slice(0, 2).toReversed()), true)]
}

/**
 * The shapes of a shapefile's record.
 *
 * @param view the record, from its type on
 * @param project what makes places of its numbers
 * @returns the shapes
 */
function recordShapes(view: DataView, project: Projection): Shape[] {
  const type = view.getInt32(0, true) % 10
  if (type !== 3 && type !== 5) {
    return []
  }
  const [parts, count] = [view.getInt32(36, true), view.getInt32(40, true)]
  const starts = Array.from({ length: parts }, (_, i) => view.getInt32(44 + 4 * i, true))
  const base = 44 + 4 * parts
  const pair = (i: number): Pair => {
    const { lat, lon } = project(view.getFloat64(base + 16 * i, true), view.getFloat64(base + 16 * i + 8, true))

    return [lon, lat]
  }

  return starts.map((start, i) => {
    const pairs = Array.from({ length: (starts[i + 1] ?? count) - start }, (_, n) => pair(start + n))

    return shapeOf(pairs, type === 5)
  })
}

/**
 * The shapes of an ESRI shapefile: its polygons and lines.
 *
 * @param data the file
 * @param project what makes places of its numbers
 * @returns the shapes
 */
function fromShp(data: Uint8Array, project: Projection): Shape[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const shapes: Shape[] = []
  let at = 100
  while (at + 12 <= data.byteLength) {
    const length = view.getInt32(at + 4) * 2
    shapes.push(...recordShapes(new DataView(data.buffer, data.byteOffset + at + 8, length), project))
    at += 8 + length
  }

  return shapes
}

/** What reads each kind of file, by the end of its name. */
const READERS: Readonly<Record<string, (data: Uint8Array, text: () => string, project: Projection) => Shape[]>> = {
  kml: (_, text) => fromKml(text()),
  gpx: (_, text) => fromGpx(text()),
  json: (_, text) => fromGeoJson(text()),
  geojson: (_, text) => fromGeoJson(text()),
  dxf: (_, text, project) => fromDxf(text(), project),
  poly: (_, text) => fromPoly(text()),
  shp: (data, _, project) => fromShp(data, project),
}

/**
 * Reads, with whatever goes wrong a `ShapeFileError`: a file that is broken has no shapes.
 *
 * @param read the reading
 * @returns the shapes
 */
function attempt(read: () => Shape[]): Shape[] {
  try {
    return read()
  } catch (error) {
    throw error instanceof ShapeFileError ? error : new ShapeFileError('broken')
  }
}

/**
 * The shapes that have two points or more; a `ShapeFileError` when there are none.
 *
 * @param all the shapes
 * @returns those
 */
function sound(all: readonly Shape[]): Shape[] {
  const shapes = all.filter(({ points, loose }) => [loose, points.length > 1].includes(true))
  if (shapes.length === 0) {
    throw new ShapeFileError('no shapes')
  }

  return shapes
}

/**
 * What a file that doesn't say is in: degrees, but a drawing in metres is taken for UTM.
 *
 * @param name the file's name
 * @param near a place it is in the zone of, when one is known
 * @returns what makes a place of its numbers
 */
function unsaid(name: string, near: Position | null): Projection {
  if (near === null || !/\.dxf$/iu.test(name)) {
    return (lon, lat) => ({ lat, lon })
  }
  const { zone, north } = toUtm(near)

  return (easting, northing) => fromUtm({ zone, north, easting, northing })
}

/**
 * What makes a place of a file's numbers; a `ShapeFileError` when that is not known.
 *
 * @param name the file's name
 * @param prj what the file beside it says, if there is one
 * @param near a place it is near, when one is known
 * @returns what does
 */
function projectFor(name: string, prj: string | undefined, near: Position | null): Projection {
  const project = prj === undefined ? unsaid(name, near) : projectionOf(prj)
  if (project === null) {
    throw new ShapeFileError('not known')
  }

  return project
}

/**
 * The shapes of a file; a `ShapeFileError` when it has none, or is not one of a kind that is known.
 *
 * @param name the file's name
 * @param data the file
 * @param prj the `.prj` file that says what coordinates a shapefile is in (none: degrees)
 * @param near a place a drawing is near, when one is known
 * @returns the shapes that have two points or more
 */
export function parseShapes(name: string, data: Uint8Array, prj?: string, near: Position | null = null): Shape[] {
  const read = READERS[name.split('.').at(-1)!.toLowerCase()]
  const project = projectFor(name, prj, near)
  if (read === undefined) {
    throw new ShapeFileError('not known')
  }

  return sound(attempt(() => read(data, () => new TextDecoder().decode(data), project)))
}

/**
 * A polygon as Mission Planner's polygon file.
 *
 * @param points its corners
 * @returns the file
 */
export function formatPolygon(points: readonly Position[]): string {
  return `#saved by Flight Deck\n${points.map(({ lat, lon }) => `${lat} ${lon}\n`).join('')}`
}
