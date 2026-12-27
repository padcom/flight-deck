// The steps before a vehicle's first use, by its kind and its parameters.
import { expect, it } from 'vitest'
import { firstSteps } from './firstUse'

/** The parameters of a vehicle. */
type Params = Readonly<Record<string, number>>

/** A vehicle whose sensors and radio are calibrated. */
const CALIBRATED: Params = {
  INS_ACCOFFS_X: 0.1, INS_ACCOFFS_Y: 0, INS_ACCOFFS_Z: 0.2, INS_ACC2_ID: 0, INS_ACC2OFFS_X: 0,
  COMPASS_ENABLE: 1, COMPASS_USE: 1, COMPASS_PRIO1_ID: 7, COMPASS_DEV_ID: 7, COMPASS_OFS_X: 5, COMPASS_OFS_Y: 0, COMPASS_OFS_Z: 0,
  ...Object.fromEntries([1, 2, 3, 4].flatMap(n => [[`RC${n}_MIN`, 1000], [`RC${n}_MAX`, 2000]])),
}

/**
 * The outputs with some functions, the first output's first.
 *
 * @param functions the functions
 * @returns the parameters
 */
const outputs = (...functions: number[]): Params => Object.fromEntries(functions.map((fn, at) => [`SERVO${at + 1}_FUNCTION`, fn]))

/**
 * The steps of a vehicle, each with how it is.
 *
 * @param type its MAV_TYPE
 * @param params its parameters
 * @returns the statuses by step
 */
function steps(type: number | null, params: Params): Record<string, string> {
  return Object.fromEntries(firstSteps(type, name => params[name]).map(({ id, status }) => [id, status]))
}

it('has a new copter do everything, and a set up one only look at its motors', () => {
  const fresh = {
    FRAME_CLASS: 0, INS_ACCOFFS_X: 0, COMPASS_ENABLE: 1, COMPASS_USE: 1, COMPASS_DEV_ID: 7, COMPASS_PRIO1_ID: 7,
    RC1_MIN: 1100, RC1_MAX: 1900, ...outputs(0, 0, 0, 0),
  }
  expect(steps(2, fresh)).toEqual({
    frame: 'todo', accel: 'todo', compass: 'todo', radio: 'todo', motors: 'todo', spin: 'check',
  })
  expect(steps(2, { ...CALIBRATED, FRAME_CLASS: 1, ...outputs(33, 34, 35, 36) })).toEqual({
    frame: 'done', accel: 'done', compass: 'done', radio: 'done', motors: 'done', spin: 'check',
  })
  expect(steps(13, { FRAME_CLASS: 2, ...outputs(33, 34, 35, 36) }).motors).toBe('todo')
})

it('says it can\'t tell what the vehicle has no parameters of', () => {
  expect(steps(2, { FRAME_CLASS: 1 })).toMatchObject({ accel: 'check', compass: 'check', radio: 'check', motors: 'check' })
})

it('asks for every accelerometer and compass in use', () => {
  expect(steps(1, { ...CALIBRATED, INS_ACC2_ID: 9 }).accel).toBe('todo')
  const second = { ...CALIBRATED, COMPASS_PRIO2_ID: 8, COMPASS_DEV_ID2: 8, COMPASS_USE2: 1 }
  expect(steps(1, second).compass).toBe('todo')
  expect(steps(1, { ...second, COMPASS_USE2: 0 }).compass).toBe('done')
  expect(steps(1, { ...CALIBRATED, COMPASS_DEV_ID: 0, COMPASS_PRIO1_ID: 0 }).compass).toBe('todo')
})

it('asks for no compass that is not used, or on a plane learnt in flight', () => {
  expect(steps(1, { ...CALIBRATED, COMPASS_USE: 0 })).not.toHaveProperty('compass')
  expect(steps(1, { ...CALIBRATED, COMPASS_LEARN: 3 })).not.toHaveProperty('compass')
  expect(steps(2, { ...CALIBRATED, COMPASS_LEARN: 3 })).toHaveProperty('compass')
})

it('follows the sticks where RCMAP_ has them', () => {
  const moved = { ...CALIBRATED, RCMAP_THROTTLE: 6, RC6_MIN: 1400, RC6_MAX: 2000 }
  expect(steps(10, moved).radio).toBe('todo')
})

it('has a plane look at its surfaces, and a QuadPlane at its lift motors too', () => {
  const plane = { ...CALIBRATED, ...outputs(4, 19, 70, 21) }
  expect(steps(1, plane)).toEqual({ accel: 'done', compass: 'done', radio: 'done', surfaces: 'check' })
  expect(steps(1, { ...CALIBRATED, ...outputs(0, 0) }).surfaces).toBe('todo')
  const quadplane = { ...plane, Q_ENABLE: 1, Q_FRAME_CLASS: 1 }
  expect(steps(1, quadplane)).toMatchObject({ frameCheck: 'check', motors: 'todo', spin: 'check' })
  expect(steps(1, { ...quadplane, ...outputs(4, 19, 70, 21, 33, 34, 35, 36) }).motors).toBe('done')
})

it('checks a rover\'s outputs as its firmware does', () => {
  const drive = (params: Params) => steps(10, params).drive
  expect([outputs(26, 0, 70), outputs(73, 0, 74), outputs(33, 34, 35), { ...outputs(26), SAIL_ENABLE: 1 }].map(p => drive(p)))
    .toEqual(['done', 'done', 'done', 'done'])
  expect([outputs(0, 0), outputs(26), outputs(0, 0, 70), outputs(73)].map(p => drive(p)))
    .toEqual(['todo', 'todo', 'todo', 'todo'])
})

it('has a helicopter set up its rotor and its interlock', () => {
  const heli = { ...CALIBRATED, FRAME_CLASS: 6, H_RSC_MODE: 1, H_COL_ANG_MIN: -90, H_COL_ANG_MAX: 10 }
  expect(steps(4, heli)).toEqual({ rotor: 'todo', accel: 'done', compass: 'done', radio: 'done', interlock: 'todo' })
  expect(steps(4, { ...heli, H_COL_ANG_MIN: -4, RC8_OPTION: 32 })).toMatchObject({ rotor: 'check', interlock: 'done' })
})

it('has a submarine have something that disarms it, and no radio', () => {
  expect(steps(12, CALIBRATED)).toEqual({ frameCheck: 'check', accel: 'done', compass: 'done', disarm: 'todo', spin: 'check' })
  expect(steps(12, { BTN6_FUNCTION: 4 }).disarm).toBe('done')
  expect(steps(12, { RC7_OPTION: 153 }).disarm).toBe('done')
})

it('has no steps for what is not armed, or not known', () => {
  expect([firstSteps(null, () => undefined), firstSteps(5, () => undefined)]).toEqual([[], []])
})
