import {
  Attitude, GlobalPositionInt, GpsRawInt, Heartbeat, HomePosition, MavModeFlag, MavType, ParamValue, RcChannels, SysStatus,
  BatteryStatus, NavControllerOutput, ServoOutputRaw, VfrHud, Vibration,
} from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { modeName } from './modes'
import { applyMessage, emptyState } from './state'

/**
 * A message with some fields set.
 *
 * @param message the message
 * @param fields the fields
 * @returns the message
 */
function made<T extends object>(message: T, fields: Partial<T>): T {
  return Object.assign(message, fields)
}

it('reads the heartbeat: mode by vehicle type, armed from the base mode', () => {
  const hb = made(new Heartbeat(), { type: MavType.QUADROTOR, customMode: 5, baseMode: MavModeFlag.SAFETY_ARMED | 1 })
  const state = applyMessage(emptyState(), hb, 10)
  expect(state.heartbeat).toMatchObject({ mode: 5, modeName: 'LOITER', armed: true, at: 10 })
  expect(modeName(MavType.FIXED_WING, 10)).toBe('AUTO')
  expect(modeName(MavType.GROUND_ROVER, 4)).toBe('HOLD')
  expect(modeName(MavType.QUADROTOR, 99)).toBe('MODE 99')
})

it('converts attitude and position to degrees, metres and metres per second', () => {
  const att = made(new Attitude(), { roll: Math.PI / 6, pitch: -Math.PI / 12, yaw: -Math.PI / 2 })
  const pos = made(new GlobalPositionInt(), {
    lat: 515_000_000, lon: -1_234_567, alt: 120_500, relativeAlt: 20_250, vx: 150, vy: -50, vz: -100, hdg: 65_535,
  })
  const state = applyMessage(applyMessage(emptyState(), att, 1), pos, 2)
  expect(state.attitude?.roll).toBeCloseTo(30)
  expect(state.attitude?.pitch).toBeCloseTo(-15)
  expect(state.attitude?.yaw).toBeCloseTo(270)
  expect(state.position).toEqual({
    lat: 51.5, lon: -0.1234567, altMsl: 120.5, altRel: 20.25, vn: 1.5, ve: -0.5, vd: -1, heading: null, at: 2,
  })
})

it('reads the HUD, battery, GPS and home, with the unknown markers as null', () => {
  let state = emptyState()
  state = applyMessage(state, made(new VfrHud(), { groundspeed: 4, climb: 0.5, heading: 90, throttle: 40 }), 1)
  state = applyMessage(state, made(new SysStatus(), { voltageBattery: 12_600, currentBattery: -1, batteryRemaining: 80 }), 1)
  state = applyMessage(state, made(new GpsRawInt(), { fixType: 3, satellitesVisible: 255, eph: 120 }), 1)
  state = applyMessage(state, made(new HomePosition(), { latitude: 515_000_000, longitude: 0, altitude: 100_000 }), 1)
  expect(state.hud).toMatchObject({ groundspeed: 4, climb: 0.5, heading: 90, throttle: 40 })
  expect(state.battery).toEqual({ voltage: 12.6, current: null, remaining: 80, at: 1 })
  expect(state.gps).toEqual({ fix: 3, satellites: null, hdop: 1.2, geoid: null, at: 1 })
  expect(state.home).toEqual({ lat: 51.5, lon: 0, alt: 100, at: 1 })
})

it('leaves the state as it is for a message it does not use', () => {
  const state = emptyState()
  expect(applyMessage(state, new ParamValue(), 1)).toBe(state)
})

it('reads the radio\'s channels from RC_CHANNELS', () => {
  const rc = made(new RcChannels(), { chancount: 3, chan1Raw: 1500, chan2Raw: 65535, chan3Raw: 1800, rssi: 255 })
  expect(applyMessage(emptyState(), rc, 7).rc).toEqual({ channels: [1500, 0, 1800], rssi: -1, at: 7 })
})

it('keeps the other values by name, each until it is said again, and null for what is unknown', () => {
  let state = applyMessage(emptyState(), made(new NavControllerOutput(), { wpDist: 120, altError: -1.5 }), 1)
  state = applyMessage(state, made(new Vibration(), { vibrationX: 3.5, vibrationY: Number.NaN }), 2)
  state = applyMessage(state, made(new ServoOutputRaw(), { port: 0, servo1Raw: 1100, servo16Raw: 1900 }), 3)
  state = applyMessage(state, made(new BatteryStatus(), { id: 0, currentConsumed: 850, temperature: 32_767 }), 4)
  state = applyMessage(state, made(new BatteryStatus(), { id: 1, voltages: [12_000, 65_535], currentConsumed: -1 }), 5)
  expect(state.values).toMatchObject({
    wpDist: 120, altError: -1.5, vibeX: 3.5, vibeY: null, servo1: 1100, servo16: 1900, consumed: 850, batteryTemp: null,
    battery2Voltage: 12, battery2Consumed: null,
  })
})

it('counts the time in the air: armed, with the throttle up, and heard', () => {
  const beat = (armed: boolean) => made(new Heartbeat(), { baseMode: armed ? MavModeFlag.SAFETY_ARMED : 1 })
  let state = applyMessage(emptyState(), made(new VfrHud(), { throttle: 45 }), 0)
  for (const [armed, at] of [[false, 0], [true, 1000], [true, 2000], [true, 3000], [true, 60_000], [false, 61_000]] as const) {
    state = applyMessage(state, beat(armed), at)
  }
  expect(state.values.timeInAir).toBe(3)
  state = applyMessage(state, beat(false), 62_000)
  expect(state.values.timeInAir).toBe(3)
})
