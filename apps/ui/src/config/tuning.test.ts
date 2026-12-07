import { expect, it } from 'vitest'
import { alike, isDoubled, pairOf, slid, slidersOf } from './tuning'

it('moves the parameters that go with a slider', () => {
  const [rollPitch, climb] = slidersOf(name => ['ATC_RAT_RLL_P', 'PSC_ACCZ_P'].includes(name))
  expect(slid(rollPitch!, 0.12)).toEqual([
    ['ATC_RAT_RLL_P', 0.12], ['ATC_RAT_RLL_I', 0.12], ['ATC_RAT_PIT_P', 0.12], ['ATC_RAT_PIT_I', 0.12],
  ])
  expect(slid(climb!, 0.4)).toEqual([['PSC_ACCZ_P', 0.4], ['PSC_ACCZ_I', 0.8]])
})

it('knows which of pitch goes with which of roll', () => {
  expect(['ATC_RAT_RLL_P', 'Q_A_ANG_PIT_P', 'ATC_ACCEL_R_MAX', 'ATC_RATE_P_MAX', 'ATC_RAT_YAW_P'].map(pairOf))
    .toEqual(['ATC_RAT_PIT_P', 'Q_A_ANG_RLL_P', 'ATC_ACCEL_P_MAX', 'ATC_RATE_R_MAX', null])
})

it('sees whether roll and pitch are alike', () => {
  expect(alike(new Map([['ATC_RAT_RLL_P', 1], ['ATC_RAT_PIT_P', 1], ['X', 2]]))).toBe(true)
  expect(alike(new Map([['ATC_RAT_RLL_P', 1], ['ATC_RAT_PIT_P', 2]]))).toBe(false)
})

it('knows what is about to be more than doubled', () => {
  expect([isDoubled({ vehicle: 0.1, draft: 0.25 }), isDoubled({ vehicle: 0.1, draft: 0.2 })]).toEqual([true, false])
  expect(isDoubled({ vehicle: 0.1, draft: null })).toBe(false)
})
