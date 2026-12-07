import { expect, it } from 'vitest'
import { canGpses } from './canGps'

it('lists the receivers on the CAN bus: those with a place, and those found', () => {
  const values: Record<string, number> = { GPS1_CAN_OVRIDE: 125, GPS2_CAN_OVRIDE: 0, GPS1_CAN_NODEID: 124, GPS_CAN_NODEID2: 125 }
  expect(canGpses(name => values[name])).toEqual([{ node: 125, place: 1, found: 2 }, { node: 124, place: null, found: 1 }])
  expect(canGpses(() => undefined)).toEqual([])
})
