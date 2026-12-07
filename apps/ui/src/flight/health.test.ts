import { unknownVehicle } from '../backend/vehicle'
import { expect, it } from 'vitest'
import { batteryTone, healthCells, messageAlarms, stateAlarms } from './health'

const said = (severity: number, at: number, text: string) => ({ system: 1, severity, at, text })
const vehicle = (values: Record<string, number>, systemStatus = 4) => ({
  ...unknownVehicle(), values, heartbeat: { type: 2, autopilot: 3, mode: 0, modeName: '', armed: false, systemStatus, at: 0 },
})

it('warns of a failsafe, the safety, the fence and the sensors that fail', () => {
  expect(stateAlarms(vehicle({}))).toEqual([])
  const bad = vehicle({ outputsSafe: 1, fenceBreached: 1, sensorsBad: 0x40010004 }, 5)
  expect(stateAlarms(bad).map(alarm => Object.values(alarm)[0]))
    .toEqual(['failsafe', 'safety', 'fence', 'compass', 'radio', 'propulsion'].map(id => `flight.alarm.${id}`))
})

it('shows the messages that matter for a while, the newest first, each once', () => {
  const messages = [
    said(2, 0, 'old'), said(2, 5000, 'PreArm: a'), said(6, 6000, 'info'), said(2, 7000, 'b'), said(2, 8000, 'PreArm: a'),
  ]
  expect(messageAlarms(messages, 12_000)).toEqual([{ text: 'PreArm: a' }, { text: 'b' }])
})

it('colours what is not well', () => {
  const cells = healthCells({
    ...vehicle({ ekfVelocity: 0.6, ekfCompass: 0.1, vibeX: 70, linkQuality: 100, gps2Fix: 1, gps2Satellites: 3 }),
  })
  expect(cells.map(({ id, tone }) => `${id} ${tone}`))
    .toEqual(['gps default', 'gps2 error', 'ekf warn', 'vibration error', 'link default'])
  expect(cells[0]!.says).toBeNull()
  expect(healthCells(vehicle({})).map(({ id }) => id)).not.toContain('gps2')
})

it('colours a battery by its failsafe voltages, when they are set', () => {
  expect([10, 10.5, 11].map(volts => batteryTone(volts, 10.5, 10))).toEqual(['error', 'warn', 'default'])
  expect(batteryTone(3, 0, 0)).toBe('default')
})
