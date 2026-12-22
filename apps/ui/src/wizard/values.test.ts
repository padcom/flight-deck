import { expect, it } from 'vitest'
import { PAGES } from '../config/pages'
import { KINDS, kindOf, kindOfStep, phasesFor, phasesOf, stepById, stepsOf, vehicleIs } from './steps'
import { NO_PARTS, type Parts, isSet, proposals } from './values'

const PARTS: Parts = { ...NO_PARTS, prop: 10, cells: 4, chemistry: 'lipo', capacity: 5000, poles: 14, esc: 'yes', mcu: 'faster' }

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

/** Every step. */
const STEPS = KINDS.flatMap(stepsOf)

it('has the steps of each kind in order, each once, with pages that there are and rules that there are', () => {
  expect(phasesOf('copter').map(({ optional }) => optional)).toContain(true)
  expect(new Set(STEPS.map(({ id }) => id)).size).toBe(STEPS.length)

  for (const kind of KINDS) {
    const ids = stepsOf(kind).map(({ id }) => id)
    expect(ids.length).toBeGreaterThan(15)
    expect(ids).toEqual(ids.toSorted())
    expect(ids.every(id => kindOfStep(id) === kind)).toBe(true)
  }
  expect(STEPS.flatMap(({ pages }) => pages).filter(id => !PAGES.some(page => page.id === id))).toEqual([])
  expect(STEPS.flatMap(({ links }) => links).every(({ url }) => url.startsWith('https://'))).toBe(true)
  const worked = STEPS.filter(({ changes }) => changes.some(({ value }) => value === null))
  expect(worked.filter(({ rule }) => rule === '').map(({ id }) => id)).toEqual([])
})

it('is for multicopters, helicopters, planes and rovers; the one chosen when none is connected', () => {
  expect([2, 13, 4, 1, 20, 10, 11, 12, 6].map(type => kindOf(type, 'plane')))
    .toEqual(['copter', 'copter', 'heli', 'plane', 'plane', 'rover', 'rover', undefined, undefined])
  expect(['', 'rover', 'heli', 'sub'].map(chosen => kindOf(null, chosen))).toEqual(['copter', 'rover', 'heli', 'copter'])
})

it('works out a plane\'s speeds and pitch rates', () => {
  const plane = { ...NO_PARTS, stall: 10, cruise: 16 }
  expect(proposed('plane_11_airspeeds', plane)).toEqual({
    AIRSPEED_MIN: 13, AIRSPEED_CRUISE: 16, AIRSPEED_MAX: 32, SCALING_SPEED: 16,
  })
  expect(proposed('plane_11_airspeeds', { ...plane, cruise: 12, stall: 14 })).toMatchObject({ AIRSPEED_MAX: 27 })
  expect(proposed('plane_11_airspeeds', NO_PARTS)).toEqual({})
  expect(proposed('plane_18_turns', { ...NO_PARTS, cruise: 20 })).toEqual({ PTCH2SRV_RMAX_UP: 28, PTCH2SRV_RMAX_DN: 28 })
})

it('works out a rover\'s frame, outputs, battery and controllers', () => {
  expect(proposed('rover_01_frame', { ...NO_PARTS, body: 'boat' })).toEqual({ FRAME_CLASS: 2 })
  expect(proposed('rover_08_outputs', { ...NO_PARTS, steering: 'skid' })).toEqual({ SERVO1_FUNCTION: 73, SERVO3_FUNCTION: 74 })
  expect(proposed('rover_07_battery', PARTS)).toMatchObject({ BATT_CAPACITY: 5000, BATT_LOW_MAH: 1000, BATT_LOW_VOLT: 14.4 })
  expect(proposed('rover_17_turn_rate_pid', NO_PARTS, { ATC_STR_RAT_FF: 0.5, ACRO_TURN_RATE: 120 })).toEqual({
    ATC_STR_RAT_P: 0.1, ATC_STR_RAT_I: 0.1, ATC_STR_RAT_D: 0, ATC_STR_RAT_MAX: 120, GCS_PID_MASK: 0,
  })
  expect(proposed('rover_20_navigation_finish', NO_PARTS, { PSC_VEL_P: 1.5 })).toEqual({ PSC_VEL_I: 0.3 })
})

it('works out a helicopter\'s collective, tail, rotor speed and autotune', () => {
  expect(proposed('heli_10_collective', NO_PARTS, { H_COL_ZERO_THRST: -3 })).toEqual({ H_COL_LAND_MIN: -5 })
  expect(proposed('heli_10_collective', NO_PARTS, { H_COL_ZERO_THRST: 0 })).toEqual({ H_COL_LAND_MIN: -2 })
  expect(proposed('heli_11_tail', { ...NO_PARTS, cells: 6 })).toEqual({
    H_COL2YAW: 0.5, H_DDFP_BAT_V_MAX: 25.2, H_DDFP_BAT_V_MIN: 19.8,
  })
  expect(proposed('heli_12_rsc', NO_PARTS, { H_RSC_RUNUP_TIME: 10 })).toEqual({ H_RSC_CRITICAL: 70 })
  expect(proposed('heli_21_autotune_ff', { ...NO_PARTS, rotor: 0.7 })).toMatchObject({ AUTOTUNE_FRQ_MAX: 100, AUTOTUNE_SEQ: 1 })
  expect(proposed('heli_21_autotune_ff', { ...NO_PARTS, rotor: 1.6 })).not.toHaveProperty('AUTOTUNE_FRQ_MAX')
  const read = (name: string): number | undefined => (name.startsWith('ATC_ACCEL') ? undefined : 1)
  const atc = proposals(stepById('heli_16_initial_atc')!, NO_PARTS, read).filter(({ current }) => current !== undefined)
  expect(Object.fromEntries(atc.map(({ name, value }) => [name, value]))).toMatchObject({
    ATC_ACC_P_MAX: 1100, ATC_RAT_PIT_FF: 0.15,
  })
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

it('shows a QuadPlane\'s steps only to a plane whose Q_ENABLE is on, or that is said to take off vertically', () => {
  const vtol = (is: string[]) => phasesFor('plane', is).flatMap(({ steps }) => steps).filter(({ when }) => when).length
  expect([vtol([]), vtol(['quadplane'])]).toEqual([0, 8])
  expect([vehicleIs(1, ''), vehicleIs(0, 'yes'), vehicleIs(undefined, 'yes'), vehicleIs(0, 'no'), vehicleIs(undefined, '')])
    .toEqual([['quadplane'], ['quadplane'], ['quadplane'], [], []])
  expect(phasesFor('copter', []).flatMap(({ steps }) => steps)).toEqual(stepsOf('copter'))
})

it('gives a QuadPlane\'s DShot motors their range, and turns on its loop rate and Quicktune', () => {
  expect(proposed('plane_01q2_vtol_motors', NO_PARTS, { Q_M_PWM_TYPE: 6 })).toEqual({ Q_M_PWM_MIN: 1000, Q_M_PWM_MAX: 2000 })
  expect(proposed('plane_01q2_vtol_motors', NO_PARTS, { Q_M_PWM_TYPE: 0 })).toEqual({})
  expect(proposed('plane_01q4_vtol_loop_rate', NO_PARTS)).toEqual({ SCHED_LOOP_RATE: 300 })
  expect(proposed('plane_15q6_vtol_quicktune_setup', NO_PARTS)).toEqual({ QWIK_ENABLE: 1 })
  // The hover throttle controller, of 4.7 and of the firmware before it (Methodic Configurator 480161bb).
  expect(proposed('plane_15q8_vtol_throttle', NO_PARTS, { Q_M_THST_HOVER: 0.4 })).toEqual({
    Q_A_THR_MIX_MAN: 0.5, Q_P_D_ACC_P: 0.04, Q_P_D_ACC_I: 0.08, Q_P_ACCZ_P: 0.4, Q_P_ACCZ_I: 0.8,
  })
})
