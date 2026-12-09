import { expect, it } from 'vitest'
import { PAGES } from '../config/pages'
import { PHASES, STEPS, STEP_PAGES, isFor, stepById } from './steps'
import { NO_PARTS, type Parts, isSet, proposals } from './values'

const PARTS: Parts = { prop: 10, cells: 4, chemistry: 'lipo', capacity: 5000, poles: 14, esc: 'yes', mcu: 'faster' }

/**
 * What a step proposes.
 *
 * @param id the step
 * @param parts the parts
 * @param vehicle the vehicle's values
 * @returns the values by name
 */
function proposed(id: string, parts: Parts, vehicle: Record<string, number> = {}): Record<string, number> {
  return Object.fromEntries(proposals(stepById(id)!, parts, name => vehicle[name]).map(({ name, value }) => [name, value]))
}

it('has the steps in order, each once, and pages that there are', () => {
  expect(PHASES.map(({ optional }) => optional)).toContain(true)
  expect(new Set(STEPS.map(({ id }) => id)).size).toBe(STEPS.length)
  expect(STEPS.map(({ id }) => id)).toEqual(STEPS.map(({ id }) => id).toSorted())
  expect(Object.values(STEP_PAGES).flat().filter(id => !PAGES.some(page => page.id === id))).toEqual([])
  expect(STEPS.flatMap(({ links }) => links).every(({ url }) => url.startsWith('https://'))).toBe(true)
})

it('is for multicopters', () => {
  expect([null, 2, 13, 4, 1, 10, 20].map(isFor)).toEqual([true, true, true, false, false, false, false])
})

it('works out the battery from its cells', () => {
  expect(proposed('10_battery', PARTS)).toEqual({
    BATT_FS_CRT_ACT: 1, BATT_FS_LOW_ACT: 2, BATT_ARM_VOLT: 15.2, BATT_LOW_VOLT: 14.4, BATT_CRT_VOLT: 13.2, BATT_CAPACITY: 5000,
    MOT_BAT_VOLT_MAX: 16.8, MOT_BAT_VOLT_MIN: 12.8,
  })
  expect(proposed('10_battery', NO_PARTS)).toEqual({ BATT_FS_CRT_ACT: 1, BATT_FS_LOW_ACT: 2 })
})

it('works out the attitude control from the propellers, as the version of ArduPilot has it', () => {
  const names = ['INS_GYRO_FILTER', 'ATC_RAT_RLL_FLTD', 'MOT_THST_EXPO', 'ATC_ANG_YAW_P', 'ATC_ACC_P_MAX', 'ATC_ACC_Y_MAX']
  const after = proposed('13_initial_atc', PARTS, Object.fromEntries(names.map(name => [name, 1])))
  expect(after).toMatchObject({
    INS_GYRO_FILTER: 42, ATC_RAT_RLL_FLTD: 21, MOT_THST_EXPO: 0.6, ATC_ANG_YAW_P: 4.5, ATC_ACC_P_MAX: 1167, ATC_ACC_Y_MAX: 270,
    ATC_THR_MIX_MAN: 0.1,
  })
  expect(proposed('13_initial_atc', PARTS, { ATC_ACCEL_P_MAX: 1 })).toMatchObject({ ATC_ACCEL_P_MAX: 116700 })
  expect(proposed('13_initial_atc', NO_PARTS)).not.toHaveProperty('INS_GYRO_FILTER')
})

it('works out the ESCs and the motors', () => {
  const esc = (type: number) => proposed('14_esc', PARTS, { MOT_PWM_TYPE: type })
  expect([esc(0), esc(5)]).toEqual([{}, { MOT_PWM_MIN: 1000, MOT_PWM_MAX: 2000 }])
  expect([proposed('12_motor', PARTS), proposed('12_motor', { ...PARTS, esc: '' })]).toEqual([{ SERVO_BLH_POLES: 14 }, {}])
})

it('works out the notch filter', () => {
  const vehicle = { INS_GYRO_FILTER: 40, MOT_THST_HOVER: 0.25, GPS1_TYPE: 1 }
  expect(proposed('25_motor_notch_filter_setup', PARTS, vehicle)).toMatchObject({
    INS_HNTCH_ENABLE: 1, INS_HNTCH_FREQ: 56, INS_HNTCH_MODE: 3, INS_HNTCH_REF: 1, INS_HNTCH_OPTS: 2,
  })
  expect(proposed('25_motor_notch_filter_setup', { ...PARTS, esc: 'no' }, vehicle)).toMatchObject({
    INS_HNTCH_MODE: 1, INS_HNTCH_REF: 0.25,
  })
  expect(proposed('25_motor_notch_filter_setup', NO_PARTS)).not.toHaveProperty('INS_HNTCH_MODE')
})

it('works out what is logged', () => {
  const vehicle = { EK3_PRIMARY: 1, MOT_THST_HOVER: 0.3 }
  const logged = (parts: Parts) => proposed('26_motor_notch_logging', parts, vehicle)
  expect(logged(PARTS)).toMatchObject({ INS_LOG_BAT_MASK: 0, INS_RAW_LOG_OPT: 9, MOT_HOVER_LEARN: 2 })
  expect(logged({ ...PARTS, prop: 18 })).toMatchObject({ INS_LOG_BAT_MASK: 2, INS_LOG_BAT_OPT: 4 })
  expect(proposed('26_motor_notch_logging', NO_PARTS, { MOT_THST_HOVER: 0.1 })).not.toHaveProperty('MOT_HOVER_LEARN')
  expect(proposed('31_pid_notch_filter_logging', NO_PARTS, vehicle)).toMatchObject({ INS_LOG_BAT_MASK: 2 })
})

it('works out the throttle and the yaw after a flight', () => {
  expect(proposed('28_throttle_controller', NO_PARTS, { MOT_THST_HOVER: Math.fround(0.3) })).toMatchObject({
    PSC_ACCZ_P: 0.3, PSC_ACCZ_I: 0.6, PSC_D_ACC_P: 0.03, PSC_D_ACC_I: 0.06,
  })
  expect(proposed('43_autotune_yaw_setup', NO_PARTS, { INS_GYRO_FILTER: 40 })).toEqual({ AUTOTUNE_AXES: 4, ATC_RAT_YAW_FLTD: 10 })
})

it('never proposes what it does not know', () => {
  expect(proposed('05_remote_controller_receiver', PARTS)).toEqual({})
  const all = STEPS.flatMap(step => proposals(step, NO_PARTS, () => undefined))
  expect(all.every(({ value }) => Number.isFinite(value))).toBe(true)
})

it('knows what is set already', () => {
  const [one] = proposals(stepById('13_initial_atc')!, NO_PARTS, name => (name === 'ATC_THR_MIX_MAN' ? Math.fround(0.1) : 5))
    .filter(({ name }) => name === 'ATC_THR_MIX_MAN')
  expect([isSet(one!), isSet({ ...one!, current: 0.2 }), isSet({ ...one!, current: undefined })]).toEqual([true, false, false])
})
