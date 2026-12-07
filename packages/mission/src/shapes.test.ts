// Polygons and lines from files.
import { expect, it } from 'vitest'
import { toUtm } from './coordinates'
import { formatPolygon, parseShapes } from './shapes'

const read = (name: string, text: string) => parseShapes(name, new TextEncoder().encode(text))
const dxfOf = (text: string) => text.split(' ').concat('').join('\r\n')
const TRIANGLE = [{ lat: 52, lon: 21 }, { lat: 53, lon: 21 }, { lat: 53, lon: 22 }]

it('reads the polygons and lines of a KML file', () => {
  const kml = `<kml><Polygon><outerBoundaryIs><LinearRing><coordinates>
    21,52,0 21,53,0 22,53,0 21,52,0 </coordinates></LinearRing></outerBoundaryIs></Polygon>
    <gx:LineString><gx:coordinates>1,2 3,4</gx:coordinates></gx:LineString></kml>`
  expect(read('a.KML', kml)).toEqual([
    { closed: true, points: TRIANGLE }, { closed: false, points: [{ lat: 2, lon: 1 }, { lat: 4, lon: 3 }] },
  ])
})

it('reads a GPX route', () => {
  expect(read('a.gpx', '<rtept lat="2" lon="1"><ele>3</ele></rtept><rtept lon=\'3\' lat=\'4\'/>')[0]!.points)
    .toEqual([{ lat: 2, lon: 1 }, { lat: 4, lon: 3 }])
})

it('reads GeoJSON', () => {
  const geometry = { type: 'Polygon', coordinates: [[[21, 52], [21, 53], [22, 53], [21, 52]]] }
  expect(read('a.geojson', JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry }] })))
    .toEqual([{ closed: true, points: TRIANGLE }])
})

it('reads the polylines of a DXF drawing', () => {
  const dxf = dxfOf('0 LWPOLYLINE 70 1 10 21 20 52 10 21 20 53 10 22 20 53 0 EOF')
  expect(read('a.dxf', dxf)).toEqual([{ closed: true, points: TRIANGLE }])
  const old = dxfOf('0 POLYLINE 70 0 0 VERTEX 10 1 20 2 0 VERTEX 10 3 20 4 0 EOF')
  expect(read('a.dxf', old)).toEqual([{ closed: false, points: [{ lat: 2, lon: 1 }, { lat: 4, lon: 3 }] }])
})

it('reads a shapefile', () => {
  const ring = [[21, 52], [21, 53], [22, 53], [21, 52]]
  const view = new DataView(new ArrayBuffer(100 + 8 + 48 + 64))
  view.setInt32(104, (48 + 64) / 2)
  view.setInt32(108, 5, true)
  view.setInt32(108 + 36, 1, true)
  view.setInt32(108 + 40, 4, true)
  ring.flat().forEach((value, i) => view.setFloat64(108 + 48 + 8 * i, value, true))
  expect(parseShapes('a.shp', new Uint8Array(view.buffer))).toEqual([{ closed: true, points: TRIANGLE }])
})

it('reads the polygon file it writes', () => {
  expect(read('a.poly', formatPolygon(TRIANGLE))).toEqual([{ closed: true, points: TRIANGLE }])
})

it('refuses what is not known, broken, empty or not in degrees', () => {
  for (const [name, text] of [['a.doc', ''], ['a.json', '{'], ['a.kml', '<kml/>'], ['a.poly', '500000 6000000\n1 2']] as const) {
    expect(() => read(name, text)).toThrow()
  }
  expect(() => parseShapes('a.shp', new Uint8Array(50))).toThrow('no shapes')
})

it('reads heights, and single points', () => {
  const kml = `<Placemark><Point><altitudeMode>absolute</altitudeMode><coordinates>21,52,300</coordinates></Point></Placemark>
    <Placemark><Point><coordinates>22,53,0</coordinates></Point></Placemark>`
  expect(read('a.kml', kml)).toEqual([
    { closed: false, loose: true, absolute: true, points: [{ lat: 52, lon: 21, alt: 300 }, { lat: 53, lon: 22 }] },
  ])
  const geo = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2, 3] } }] }
  expect(read('a.geojson', JSON.stringify(geo))).toEqual([{ closed: false, loose: true, points: [{ lat: 2, lon: 1, alt: 3 }] }])
})

it('reads a shapefile in the coordinates of its .prj', () => {
  const view = new DataView(new ArrayBuffer(100 + 8 + 48 + 32))
  view.setInt32(104, (48 + 32) / 2)
  view.setInt32(108, 3, true)
  view.setInt32(108 + 36, 1, true)
  view.setInt32(108 + 40, 2, true)
  const places = [0, 0, 1_113_194.9, 0]
  places.forEach((value, i) => view.setFloat64(108 + 48 + 8 * i, value, true))
  const data = new Uint8Array(view.buffer)
  const [shape] = parseShapes('a.shp', data, 'PROJCS["X",PROJECTION["Mercator_Auxiliary_Sphere"],UNIT["Meter",1]]')
  expect(shape!.points[1]!.lon).toBeCloseTo(10, 4)
  expect(() => parseShapes('a.shp', data)).toThrow()
  expect(() => parseShapes('a.shp', data, 'what')).toThrow()
})

it('takes a drawing in metres for UTM near where one is', () => {
  const at = { lat: 52.2, lon: 21 }
  const { easting, northing } = toUtm(at)
  const line = `0\nLINE\n10\n${easting}\n20\n${northing}\n11\n${easting + 100}\n21\n${northing}\n0\nEOF\n`
  const data = new TextEncoder().encode(line)
  const [shape] = parseShapes('a.dxf', data, undefined, { lat: 52, lon: 20.5 })
  expect(shape!.points[0]!.lat).toBeCloseTo(52.2, 6)
  expect(shape!.points[0]!.lon).toBeCloseTo(21, 6)
  expect(() => parseShapes('a.dxf', data)).toThrow('not degrees')
})
