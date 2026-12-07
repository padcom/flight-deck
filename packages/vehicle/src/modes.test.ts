import { CopterMode, MavType, PlaneMode, RoverMode, SubMode, TrackerMode } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { modeFamilyOf, modeName, modeOptions } from './modes'

/** A vehicle of each family, and the generated dialect's modes of it. */
const FAMILIES: [number, { nameOf(mode: number): string | null }][] = [
  [MavType.QUADROTOR, CopterMode],
  [MavType.FIXED_WING, PlaneMode],
  [MavType.GROUND_ROVER, RoverMode],
  [MavType.SUBMARINE, SubMode],
  [MavType.ANTENNA_TRACKER, TrackerMode],
]

it('names every mode as the generated dialect does, and no other', () => {
  for (const [type, modes] of FAMILIES) {
    const numbers = Array.from({ length: 64 }, (_, i) => i).filter(i => modes.nameOf(i) !== null)
    expect(modeOptions(type).map(o => o.value)).toEqual(numbers)
    expect(modeOptions(type).map(o => o.name)).toEqual(numbers.map(n => modes.nameOf(n)))
  }
})

it('picks the table by vehicle type: Copter for the multirotors, the helicopter and anything else', () => {
  expect([2, 4, 13, 1, 20, 10, 11, 12, 5, 7, 0].map(t => modeFamilyOf(t)).join(' '))
    .toBe('copter copter copter plane plane rover rover sub tracker blimp copter')
  expect(modeName(MavType.HEXAROTOR, 16)).toBe('POSHOLD')
  expect(modeName(MavType.SURFACE_BOAT, 4)).toBe('HOLD')
  expect(modeName(MavType.SUBMARINE, 5)).toBe('MODE 5')
})
