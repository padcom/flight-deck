import { expect, it } from 'vitest'
import { initialTune } from './initialTune'

const INPUT = { prop: 12, cells: 4, full: 4.2, empty: 3.3, flame: false, safety: false }

it('works out Mission Planner\'s values for its own example, a 12 inch propeller on four LiPo cells', () => {
  const tune = initialTune(INPUT, name => !name.includes('_ACC_') && name !== 'Q_FRAME_CLASS')
  expect(Object.fromEntries(tune)).toMatchObject({
    ACRO_YAW_P: 2.8, ATC_ACCEL_P_MAX: 99700, ATC_ACCEL_R_MAX: 99700, ATC_ACCEL_Y_MAX: 25200, INS_GYRO_FILTER: 36,
    ATC_RAT_PIT_FLTD: 18, ATC_RAT_YAW_FLTE: 2, ATC_RAT_YAW_FLTD: 0, MOT_THST_EXPO: 0.63, BATT_ARM_VOLT: 14.7, BATT_CRT_VOLT: 14,
    BATT_LOW_VOLT: 14.4, MOT_BAT_VOLT_MAX: 16.8, MOT_BAT_VOLT_MIN: 13.2,
  })
  expect([tune.has('MOT_PWM_MIN'), tune.has('FENCE_ENABLE')]).toEqual([false, false])
})

it('has the accelerations in degrees for a vehicle that does, and a VTOL plane\'s names', () => {
  const tune = initialTune({ ...INPUT, safety: true }, name => !name.includes('_ACCEL_'))
  expect(tune.get('Q_A_ACC_P_MAX')).toBe(997)
  expect(tune.get('Q_M_BAT_VOLT_MAX')).toBe(16.8)
  expect(tune.has('FENCE_ENABLE')).toBe(false)
})

it('takes the ESCs and the safety settings, and only what the vehicle has', () => {
  const names = new Set(['MOT_PWM_MIN', 'MOT_THST_EXPO', 'FENCE_ALT_MAX'])
  const tune = initialTune({ ...INPUT, flame: true, safety: true }, name => names.has(name))
  expect([...tune].sort()).toEqual([['FENCE_ALT_MAX', 120], ['MOT_PWM_MIN', 1100], ['MOT_THST_EXPO', 0.2]])
})

it('keeps to the limits for large propellers', () => {
  const tune = initialTune({ ...INPUT, prop: 40 }, () => true)
  expect([tune.get('INS_GYRO_FILTER'), tune.get('MOT_THST_EXPO') ?? tune.get('Q_M_THST_EXPO')]).toEqual([20, 0.8])
})
