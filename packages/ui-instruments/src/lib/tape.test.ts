// The HUD's tapes.
import { expect, it } from 'vitest'
import { HEADING_TICKS, nearest, tapeMove, ticksAbout } from './tape'

it('has marks about the value, and all round for the heading', () => {
  const ticks = ticksAbout('altitude', 103)
  expect([ticks[0]! < 80, ticks.includes(100), ticks.at(-1)! > 126]).toEqual([true, true, true])
  expect(HEADING_TICKS.find(({ at }) => at === 360)?.label).toBe('N')
  expect(HEADING_TICKS.find(({ at }) => at === -10)?.label).toBe('35')
})

it('moves up for more, and left for a heading to the right', () => {
  expect([tapeMove('speed', 5), tapeMove('heading', 10)]).toEqual(['translate(0 40.0)', 'translate(-30.0 0)'])
})

it('keeps a target in sight, the short way round for a heading', () => {
  expect(nearest('altitude', 500, 100)).toBe(122.5)
  expect(nearest('heading', 10, 350)).toBe(370)
  expect(nearest('heading', 350, 10)).toBe(-10)
})
