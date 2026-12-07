import { expect, it } from 'vitest'
import { baseStatus } from './rtkStatus'

it('says what a base tells now, and of how many satellites', () => {
  const status = baseStatus({ heard: { 1005: 1000, 1077: 9000, 1087: 1000 }, satellites: { 1077: 8 } }, 10_000)
  expect(status.map(({ id, now, satellites }) => [id, now, satellites])).toEqual([
    ['place', true, 0], ['gps', true, 8], ['glonass', false, 0], ['galileo', false, 0], ['beidou', false, 0],
  ])
})
