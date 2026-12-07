import { expect, it } from 'vitest'
import { formatAreas, parseAreas } from './areaFiles'
import { type Areas, NO_AREAS } from './areas'

const at = (lat: number, lon = 21) => ({ lat, lon })
const AREAS: Areas = {
  ...NO_AREAS, returnPoint: at(1, 2), rally: [{ ...at(52), alt: 30 }],
  fences: [
    { shape: 'polygon', kind: 'exclusion', points: [at(52), at(53), at(52, 22)] },
    { shape: 'circle', kind: 'inclusion', centre: at(52.5), radius: 40 },
  ],
}

it('reads the files it writes', () => {
  const { fences, returnPoint, rally } = AREAS
  expect(parseAreas('fence', formatAreas('fence', AREAS))).toEqual({ fences, returnPoint })
  expect(parseAreas('rally', formatAreas('rally', AREAS))).toEqual({ rally })
  expect(parseAreas('rally', formatAreas('fence', AREAS))).toBeNull()
})

it('reads the older files', () => {
  expect(parseAreas('rally', 'RALLY\t52\t21\t30\t0\t0\t0\n')).toEqual({ rally: AREAS.rally })
  expect(parseAreas('fence', '#saved by\n1 2\n52 21\n53 21\n52 22\n52 21\n')).toEqual({
    returnPoint: at(1, 2), fences: [{ shape: 'polygon', kind: 'inclusion', points: [at(52), at(53), at(52, 22)] }],
  })
  expect(parseAreas('fence', 'nothing')).toBeNull()
})
