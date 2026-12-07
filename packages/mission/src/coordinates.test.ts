import { expect, it } from 'vitest'
import { formatPlace, fromUtm, readPlace, toUtm } from './coordinates'

it('writes places on the grid', () => {
  // (the Eiffel Tower, and the Sydney Opera House)
  expect(toUtm({ lat: 48.85837, lon: 2.294481 })).toMatchObject({ zone: 31, north: true })
  expect(formatPlace({ lat: 48.85837, lon: 2.294481 }, 'mgrs')).toBe('31U DQ 48250 11951')
  expect(formatPlace({ lat: -33.8567844, lon: 151.2152967 }, 'utm')).toMatch(/^56H 33490\d\.\d 62522\d\d\.\d$/u)
  expect(formatPlace({ lat: 85, lon: 1 }, 'utm')).toBe('85.0000000, 1.0000000')
  expect(toUtm({ lat: 60, lon: 5 }).zone).toBe(32)
  expect(toUtm({ lat: 78, lon: 15 }).zone).toBe(33)
})

it('reads what it writes, all over the world', () => {
  const places = [
    { lat: 52.2, lon: 21 }, { lat: -33.8, lon: 151.2 }, { lat: 0.5, lon: -179.9 }, { lat: -79, lon: 100 }, { lat: 70, lon: 25 },
  ]
  for (const at of places) {
    const back = fromUtm(toUtm(at))
    expect(back.lat).toBeCloseTo(at.lat, 7)
    expect(back.lon).toBeCloseTo(at.lon, 7)

    for (const format of ['degrees', 'utm', 'mgrs'] as const) {
      const read = readPlace(formatPlace(at, format))!
      expect(read.lat).toBeCloseTo(at.lat, 4)
      expect(read.lon).toBeCloseTo(at.lon, 3)
    }
  }
  expect(readPlace('31UDQ4825111931')!.lat).toBeCloseTo(48.858, 3)
  expect(readPlace('here')).toBeNull()
  expect(readPlace('91 0')).toBeNull()
  expect(readPlace('31UDQ482')).toBeNull()
})
