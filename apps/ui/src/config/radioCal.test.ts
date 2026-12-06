// The radio calibration's logic: the extremes kept while the sticks move, the trims held between them, MP's rule for what is
// written, the channel map's roles, the bars.
import { expect, it } from 'vitest'
import {
  RADIO_IDLE, barValue, centred, channelRoles, isPulse, radioBars, radioResults, radioWrites, recorded, startRadio, stopRecording,
} from './radioCal'

it('keeps the lowest and highest pulse of each channel while it records, a pulse outside 800 to 2200 µs being none', () => {
  let cal = recorded(startRadio(), [1500, 1500, 1000, 0])
  cal = recorded(cal, [1100, 1900, 1900, 65535])
  cal = recorded(cal, [1950, 1050, 1000, 0, 1500])
  expect(cal.min).toEqual([1100, 1050, 1000, 0, 1500])
  expect(cal.max).toEqual([1950, 1900, 1900, 0, 1500])
  expect(recorded(RADIO_IDLE, [1000])).toBe(RADIO_IDLE)
  expect([isPulse(800), isPulse(801), isPulse(2200), isPulse(undefined)]).toEqual([false, true, false, false])
})

it('centres after the recording, the trims held between the extremes; no pulse on channel 1 is no calibration', () => {
  const cal = recorded(recorded(startRadio(), [1100, 1000, 1500]), [1900, 2000, 1500])
  const centring = stopRecording(cal)
  expect(centring.phase).toBe('centring')
  const review = centred(centring, [1500, 2100, 1500])
  expect(review).toMatchObject({ phase: 'review', trim: [1500, 2000, 1500] })
  expect(stopRecording(recorded(startRadio(), [0, 1500]))).toBe(RADIO_IDLE)
})

it('writes RCn_MIN, MAX and TRIM of the channels that make sense and the vehicle has, as MP does', () => {
  const cal = centred(stopRecording(recorded(recorded(startRadio(), [1100, 1500, 1000]), [1900, 1500, 2000])), [1500, 1500, 1000])
  const results = radioResults(cal)
  expect(results.map(r => r.valid)).toEqual([true, false, true])
  expect(radioWrites(results, name => !name.startsWith('RC3'))).toEqual([
    { name: 'RC1_MIN', value: 1100 }, { name: 'RC1_MAX', value: 1900 }, { name: 'RC1_TRIM', value: 1500 },
  ])
})

it('names the channels by the channel map, and draws at least eight bars with the extremes', () => {
  const values: Record<string, number> = { RCMAP_ROLL: 1, RCMAP_PITCH: 2, RCMAP_THROTTLE: 3, RCMAP_YAW: 4 }
  const roles = channelRoles(name => values[name])
  expect([...roles.entries()]).toEqual([[1, 'roll'], [2, 'pitch'], [3, 'throttle'], [4, 'yaw']])
  expect(channelRoles(() => undefined).size).toBe(0)
  const bars = radioBars([1500, 1600], { ...RADIO_IDLE, min: [1100], max: [1900] }, roles)
  expect(bars).toHaveLength(8)
  expect(bars[0]).toEqual({ channel: 1, pulse: 1500, min: 1100, max: 1900, role: 'roll' })
  expect(bars[7]).toEqual({ channel: 8, pulse: 0, min: 0, max: 0, role: null })
  expect([barValue(800), barValue(1500), barValue(2200)]).toEqual([0, 0.5, 1])
})
