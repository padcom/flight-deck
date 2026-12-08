// Why the vehicle does not arm.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef } from 'vue'
import type { ControlOutcome, LinkState } from '@flight-deck/contract'
import { unknownVehicle } from '../backend/vehicle'
import { createArming, reasonsOf, sameAs, standingOf } from './arming'
import { RULES, namesIn, ruleOf } from './armingRules'
import { PAGES } from '../config/pages'
import en from '../i18n/locales/en.json'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const said = (at: number, text: string) => ({ system: 1, severity: 2, at, text })
const NONE = { armed: 0, run: 0 }
const vehicle = (armed: boolean, values: Record<string, number> = {}) => ({
  ...unknownVehicle(), values, heartbeat: { type: 2, autopilot: 3, mode: 0, modeName: '', armed, systemStatus: 4, at: 0 },
})

it('keeps a reason until a run of the checks no longer says it, or it was armed', () => {
  const messages = [said(1000, 'PreArm: RC not found'), said(1100, 'PreArm: Leaning'), said(12_000, 'PreArm: RC not found')]
  expect(reasonsOf(messages, { ...NONE, now: 13_000 }).now).toEqual(['RC not found', 'Leaning'])
  expect(reasonsOf(messages, { ...NONE, now: 15_000, run: 11_000 }).now).toEqual(['RC not found'])
  expect(reasonsOf(messages, { ...NONE, now: 15_000, armed: 14_000 }).now).toEqual([])
  expect(reasonsOf(messages, { ...NONE, now: 60_000 }).now).toEqual([])
})

it('says a reason once, though what it measured changes, but tells two compasses apart', () => {
  const messages = [180, 175].map(by => said(1000, `PreArm: Check mag field (xy diff:${by}>100)`))
  expect(reasonsOf(messages, { ...NONE, now: 3000 }).now).toEqual(['Check mag field (xy diff:175>100)'])
  expect(sameAs('Compass 1 not healthy')).not.toBe(sameAs('Compass 2 not healthy'))
  expect(sameAs('RC12_MIN is greater')).not.toBe(sameAs('RC11_MIN is greater'))
})

it('keeps what only arming checks, of the last try', () => {
  const messages = [
    said(1000, 'Arm: Leaning'),
    said(20_000, 'Arm: Throttle too high'),
    said(20_100, 'Arm: RC not found'),
    said(21_000, 'PreArm: RC not found'),
  ]
  expect(reasonsOf(messages, { ...NONE, now: 40_000, run: 30_000 })).toEqual({ now: [], tried: ['Throttle too high'] })
  expect(reasonsOf(messages, { ...NONE, now: 400_000 }).tried).toEqual([])
})

it('says how it is with arming', () => {
  const none = { now: [], tried: [] }
  expect(standingOf(vehicle(false), false, none)).toBe('none')
  expect(standingOf(unknownVehicle(), true, none)).toBe('none')
  expect(standingOf(vehicle(true), true, none)).toBe('armed')
  expect(standingOf(vehicle(false, { prearmReady: 1 }), true, { now: ['x'], tried: [] })).toBe('reasons')
  expect(standingOf(vehicle(false, { prearmReady: 1 }), true, { now: [], tried: ['x'] })).toBe('reasons')
  expect(standingOf(vehicle(false, { prearmReady: 0 }), true, none)).toBe('waiting')
  expect(standingOf(vehicle(false, { prearmReady: 1 }), true, none)).toBe('ready')
  expect(standingOf(vehicle(false), true, none)).toBe('unsaid')
})

it('runs the checks of a vehicle that is there and not armed, and counts a run once its reasons have come', async () => {
  const link = ref<LinkState>({ kind: 'disconnected' })
  const state = shallowRef(vehicle(false))
  const act = vi.fn(() => Promise.resolve<ControlOutcome>({ ok: true }))
  const arming = createArming({ link, state, act })
  await arming.check()
  expect(act).not.toHaveBeenCalled()
  link.value = { kind: 'connected', target: { kind: 'sim' }, system: 1 }
  const at = Date.now()
  await arming.check()
  expect([act.mock.calls.length, arming.run.value]).toEqual([1, 0])
  vi.advanceTimersByTime(3000)
  expect(arming.run.value).toBe(at)
  arming.followed.value = 'RC not found'
  state.value = vehicle(true)
  await nextTick()
  expect([arming.followed.value, arming.armed.value > 0]).toEqual([null, true])
  await arming.check()
  expect(act).toHaveBeenCalledTimes(1)
})

it.each([
  ['3D Accel calibration needed', 'accelCalibration'],
  ['Compass calibrated requires reboot', 'reboot'],
  ['Gyros inconsistent 5 deg. Wait or reboot', 'reboot'],
  ['Compass calibration running', 'busy'],
  ['Compass not calibrated', 'compass'],
  ['Compass 2 not healthy', 'device'],
  ['Check mag field: 900, max 875, min 185', 'compassField'],
  ['Baro: Baro 1 not healthy', 'sensor'],
  ['GPS 1: Bad fix', 'gps'],
  ['Need Position Estimate', 'gps'],
  ['Fence enabled, need position estimate', 'fence'],
  ['AHRS: waiting for home', 'gps'],
  ['AHRS: EKF3 not started', 'estimate'],
  ['Need Alt Estimate', 'estimate'],
  ['EKF compass variance', 'estimate'],
  ['Roll radio min too high', 'radioCalibration'],
  ['Throttle below failsafe', 'radio'],
  ['Throttle too high', 'throttle'],
  ['Roll (RC1) is not neutral', 'radioCalibration'],
  ['Battery 1 below minimum arming voltage', 'battery'],
  ['Battery failsafe', 'battery'],
  ['Hardware safety switch', 'safety'],
  ['Motors Emergency Stopped', 'stopped'],
  ['Logging failed', 'card'],
  ['AUTO mode not armable', 'mode'],
  ['Mode requires mission', 'mission'],
  ['Motors: Check frame class and type', 'frame'],
  ['Motors: no SERVOx_FUNCTION set to Motor1', 'outputs'],
  ['Internal errors 0x10 l:200 flow_of_ctrl', 'fault'],
  ['GCS failsafe on', 'groundStation'],
  ['something new', undefined],
])('knows what "%s" means', (text, id) => {
  expect(ruleOf(text)?.id).toBe(id)
})

it('explains each reason, and sends to pages there are', () => {
  const { why } = (en.flight as unknown as { arming: { why: Record<string, string> } }).arming
  expect(Object.keys(why).toSorted()).toEqual([...new Set(RULES.map(({ id }) => id))].toSorted())
  expect(RULES.flatMap(({ page }) => page ?? []).filter(page => PAGES.every(({ id }) => id !== page))).toEqual([])
  expect(namesIn('Check FS_THR_VALUE, not RC')).toEqual(['FS_THR_VALUE'])
})
