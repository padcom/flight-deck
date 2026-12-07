import { expect, it } from 'vitest'
import { groupPage, isGroup } from './groups'
import { pageById } from './pages'

it('gives a page the parameters of its library, numbers in order', () => {
  const page = groupPage('setup.range-finder', 'ConfigHWRangeFinder', ['RNGFND10_TYPE', 'RNGFND2_TYPE', 'BATT_MONITOR'])
  expect(page?.items.map(item => item.id)).toEqual(['RNGFND2_TYPE', 'RNGFND10_TYPE'])
  expect(page?.screen).toBe('ConfigHWRangeFinder')
})

it('tells the two batteries apart', () => {
  const names = ['BATT_MONITOR', 'BATT2_MONITOR']
  expect(groupPage('setup.battery-monitor', 'x', names)?.items.map(i => i.id)).toEqual(['BATT_MONITOR'])
  expect(groupPage('setup.battery-monitor-2', 'x', names)?.items.map(i => i.id)).toEqual(['BATT2_MONITOR'])
})

it('is for pages there are, and no others', () => {
  expect(pageById('setup.adsb')).toBeDefined()
  expect([isGroup('setup.adsb'), isGroup('setup.failsafe')]).toEqual([true, false])
  expect(groupPage('setup.failsafe', 'x', [])).toBeUndefined()
})

it("puts a helicopter's parameters in sections", () => {
  const page = groupPage('setup.heli-setup', 'x', ['H_RSC_MODE', 'H_SW_TYPE', 'H_RSC_GOV_FF', 'H_COLYAW', 'IM_STB_COL_1'])
  expect(page?.items.map(i => i.id)).toEqual([
    'swash', 'H_SW_TYPE', 'governor', 'H_RSC_GOV_FF', 'throttle', 'H_RSC_MODE', 'other', 'H_COLYAW', 'IM_STB_COL_1',
  ])
})
