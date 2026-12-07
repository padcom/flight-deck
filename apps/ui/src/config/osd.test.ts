// The onboard OSD's screens.
import { expect, it } from 'vitest'
import { copies, inside, itemsOf, lookOf, moved, screensOf, settingsOf } from './osd'

const NAMES = [
  'OSD_TYPE',
  'OSD_FONT',
  'OSD1_ENABLE',
  'OSD1_ALTITUDE_EN',
  'OSD1_ALTITUDE_X',
  'OSD1_ALTITUDE_Y',
  'OSD1_BAT_VOLT_EN',
  'OSD1_BAT_VOLT_X',
  'OSD1_BAT_VOLT_Y',
  'OSD1_HALF_EN',
  'OSD2_SATS_EN',
  'OSD2_SATS_X',
  'OSD2_SATS_Y',
  'BATT_MONITOR',
]

it('finds the screens, their things and their settings', () => {
  expect(screensOf(NAMES)).toEqual([1, 2])
  expect(itemsOf(1, NAMES).map(item => item.id)).toEqual(['ALTITUDE', 'BAT_VOLT'])
  expect(itemsOf(2, NAMES)).toEqual([{ id: 'SATS', en: 'OSD2_SATS_EN', x: 'OSD2_SATS_X', y: 'OSD2_SATS_Y' }])
  expect([settingsOf(null, NAMES), settingsOf(1, NAMES)]).toEqual([['OSD_FONT', 'OSD_TYPE'], ['OSD1_ENABLE', 'OSD1_HALF_EN']])
  expect([lookOf('BAT_VOLT'), lookOf('NEW_THING')]).toEqual(['16.2V', 'NEW_THING'])
})

it('moves a thing by the arrow keys, inside the picture', () => {
  expect(moved('ArrowRight', { x: 3, y: 4 }, 'PAL')).toEqual({ x: 4, y: 4 })
  expect(moved('ArrowDown', { x: 3, y: 12 }, 'NTSC')).toEqual({ x: 3, y: 12 })
  expect(moved('ArrowDown', { x: 3, y: 12 }, 'PAL')).toEqual({ x: 3, y: 13 })
  expect(moved('a', { x: 3, y: 4 }, 'PAL')).toBeNull()
  expect(inside({ x: -2, y: 40 }, 'PAL')).toEqual({ x: 0, y: 15 })
})

it('copies a screen to another that has the thing', () => {
  const names = ['OSD1_RSSI_EN', 'OSD1_RSSI_X', 'OSD1_RSSI_Y', 'OSD2_RSSI_EN', 'OSD2_RSSI_X', 'OSD1_HOME_EN']
  expect(copies(1, 2, names)).toEqual([['OSD1_RSSI_EN', 'OSD2_RSSI_EN'], ['OSD1_RSSI_X', 'OSD2_RSSI_X']])
})
