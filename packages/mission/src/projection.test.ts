import { expect, it } from 'vitest'
import { toUtm } from './coordinates'
import { projectionOf } from './projection'

const prj = (name: string, parameters: string, unit = '"Meter",1.0') => (
  `PROJCS["X",GEOGCS["WGS",UNIT["Degree",0.017]],PROJECTION["${name}"],${parameters}UNIT[${unit}]]`
)

it('knows the coordinates of a shapefile', () => {
  const { easting, northing } = toUtm({ lat: 52.2, lon: 21 })
  const utm = projectionOf(prj('Transverse_Mercator', `PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],
    PARAMETER["Central_Meridian",21.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],`))!
  const at = utm(easting, northing)
  expect(at.lat).toBeCloseTo(52.2, 6)
  expect(at.lon).toBeCloseTo(21, 6)
  // (Poland's grid: its northing is counted from 5300 km north of the equator)
  const poland = projectionOf(prj('Transverse_Mercator', `PARAMETER["False_Easting",500000],PARAMETER["False_Northing",-5300000],
    PARAMETER["Central_Meridian",19],PARAMETER["Scale_Factor",0.9993],`))!
  expect(poland(637_000, 487_000).lat).toBeCloseTo(52.23, 1)
  const web = projectionOf(prj('Mercator_Auxiliary_Sphere', ''))!(2_337_709.3, 6_841_000)
  expect(web.lon).toBeCloseTo(21, 4)
  expect(projectionOf('GEOGCS["X"]')!(21, 52)).toEqual({ lat: 52, lon: 21 })
  expect([projectionOf('?'), projectionOf(prj('Krovak', ''))]).toEqual([null, null])
})

it('counts a grid from a latitude of its own', () => {
  const own = projectionOf(prj('Transverse_Mercator', 'PARAMETER["Latitude_Of_Origin",49],PARAMETER["Central_Meridian",-2],'))!
  const at = own(0, 0)
  expect(at.lat).toBeCloseTo(49, 6)
  expect(at.lon).toBeCloseTo(-2, 6)
})
