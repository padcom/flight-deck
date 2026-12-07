// Polygons and lines from files.
import { expect, it } from 'vitest'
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
