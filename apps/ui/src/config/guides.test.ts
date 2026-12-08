// ArduPilot's guides to the pages.
import { expect, it } from 'vitest'
import { GUIDES, guideOf } from './guides'
import { PAGES } from './pages'

it('has guides only of pages there are, and none of the Full Parameter List', () => {
  const ids = new Set(PAGES.map(page => page.id))
  expect(Object.keys(GUIDES).filter(id => !ids.has(id))).toEqual([])
  expect(guideOf('config.full-parameter-list', 2)).toBeUndefined()
})

it("gives a vehicle its own kind's guide where there is one", () => {
  expect(guideOf('setup.failsafe', null)).toBe('https://ardupilot.org/copter/docs/failsafe-landing-page.html')
  expect(guideOf('setup.failsafe', 1)).toBe('https://ardupilot.org/plane/docs/apms-failsafe-function.html')
  expect(guideOf('setup.failsafe', 10)).toBe('https://ardupilot.org/rover/docs/rover-failsafes.html')
  expect(guideOf('setup.compass', 1)).toBe(guideOf('setup.compass', 2))
})
