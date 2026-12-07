// The values of a vehicle's health, controllers and further sensors.
import { EscTelemetry5To8, type MavLinkData, NamedValueFloat, PidTuning, SysStatus, BatteryStatus } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { valuesOf } from './values'

/**
 * A message with values.
 *
 * @param message the message
 * @param values the values
 * @returns the message
 */
function made<T extends MavLinkData>(message: T, values: Partial<T>): T {
  return Object.assign(message, values)
}

it('says what is wrong, of the sensors that are there and used, and whether the vehicle is ready', () => {
  const all = { onboardControlSensorsPresent: 0x10008027, onboardControlSensorsEnabled: 0x10008026 }
  expect(valuesOf(made(new SysStatus(), { ...all, onboardControlSensorsHealth: 0x10000002 })))
    .toMatchObject({ sensorsBad: 0x8024, prearmReady: 1, outputsSafe: 0 })
  expect(valuesOf(made(new SysStatus(), { ...all, onboardControlSensorsEnabled: 0x10000000, onboardControlSensorsHealth: 0 })))
    .toMatchObject({ sensorsBad: 0x10000000, prearmReady: 0, outputsSafe: 1 })
  expect(valuesOf(new SysStatus())).toMatchObject({ sensorsBad: 0, prearmReady: null, outputsSafe: null })
})

it('names the values of a controller by its axis, of motors by their numbers, and of a script by its own name', () => {
  expect(valuesOf(made(new PidTuning(), { axis: 2, desired: 1, P: 0.5 }))).toMatchObject({ pidPitchTarget: 1, pidPitchP: 0.5 })
  expect(valuesOf(made(new PidTuning(), { axis: 99 }))).toBeUndefined()
  expect(valuesOf(made(new EscTelemetry5To8(), { rpm: [1, 2, 3, 4] }))).toMatchObject({ escRpm5: 1, escRpm8: 4 })
  expect(valuesOf(made(new NamedValueFloat(), { name: 'WATER', value: 3 }))).toEqual({ 'named.WATER': 3 })
})

it('reads the cells of a battery, and the third one', () => {
  const voltages = [4100, 3900, 4000, ...Array.from({ length: 7 }, () => 65_535)]
  expect(valuesOf(made(new BatteryStatus(), { id: 0, voltages }))).toMatchObject({ cellLowest: 3.9 })
  expect(valuesOf(made(new BatteryStatus(), { id: 0, voltages: [12_000, 65_535] }))).toMatchObject({ cellLowest: null })
  expect(valuesOf(made(new BatteryStatus(), { id: 2, voltages, currentBattery: 250, batteryRemaining: -1 })))
    .toEqual({ batVoltage3: 12, batCurrent3: 2.5, batRemaining3: null })
})
