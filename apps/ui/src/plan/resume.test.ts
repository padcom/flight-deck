// Going on with a mission.
import type { MissionItem } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { resumed } from './resume'

const item = (command: number, p1 = 0): MissionItem => ({
  command, p1, frame: 3, p2: 0, p3: 0, p4: 0, x: 1, y: 2, z: 3, autocontinue: true,
})

it('leaves out what was flown, but for the take off and what set something', () => {
  // take off, speed, waypoint, wait, waypoint, jump to 5, waypoint
  const items = [item(22), item(178), item(16), item(112), item(16, 9), item(177, 5), item(16)]
  expect(resumed(items, 5)?.map(one => [one.command, one.p1])).toEqual([[22, 0], [178, 0], [16, 9], [177, 3], [16, 0]])
})

it('is none when a jump leads to what is left out', () => {
  expect(resumed([item(22), item(16), item(16), item(177, 2)], 3)).toBeNull()
})
