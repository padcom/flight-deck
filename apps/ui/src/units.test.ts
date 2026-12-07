// The units values are shown in.
import { expect, it } from 'vitest'
import { METRIC, inHeight, inLength, inSpeed, labelled } from './units'

it('shows lengths and speeds in the units chosen', () => {
  const units = { length: 'ft', height: 'ft', speed: 'km/h' } as const
  expect(inLength(30.48, units)).toBeCloseTo(100)
  expect(inSpeed(10, units)).toBeCloseTo(36)
  expect(inSpeed(undefined, units)).toBeUndefined()
  expect(inSpeed(1852 / 3600, { ...units, speed: 'kn' })).toBeCloseTo(1)
})

it('puts the unit in the label, and leaves other units alone', () => {
  const units = { length: 'ft', height: 'ft', speed: 'mph' } as const
  expect(labelled('Altitude (m)', units)).toEqual({ label: 'Altitude (ft)', factor: 1 / 0.3048 })
  expect(labelled('Climb (m/s)', units).label).toBe('Climb (mph)')
  expect(labelled('Vibration X (m/s²)', units)).toEqual({ label: 'Vibration X (m/s²)', factor: 1 })
  expect(labelled('Altitude (m)', METRIC)).toEqual({ label: 'Altitude (m)', factor: 1 })
})

it('shows heights in a unit of their own', () => {
  const units = { length: 'm', height: 'ft', speed: 'm/s' } as const
  expect(labelled('Altitude (m)', units, 'altitude').label).toBe('Altitude (ft)')
  expect(labelled('Distance to home (m)', units, 'toHome').label).toBe('Distance to home (m)')
  expect([inHeight(30.48, units), inLength(30.48, units)]).toEqual([expect.closeTo(100), 30.48])
})
