// The samples of the ui-* packages: the HUD in each of its states, and the map with a vehicle flying a circle round home.
import { afterEach, expect, it, vi } from 'vitest'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { metresBetween } from '@flight-deck/ui-map'
import { i18n } from '../i18n'
import { HOME, HUD_STATES, circleAt, demoFlight, drawnTiles } from './demoFlight'
import HudSample from './HudSample.vue'
import MapSample from './MapSample.vue'

let mounted: VueWrapper | undefined

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
})

it('shows the HUD in each of its states, each named', () => {
  mounted = mount(HudSample, { global: { plugins: [i18n] } })
  const states = mounted.findAll('.hud-states li')

  expect(states.map(state => state.attributes('data-state'))).toEqual(Object.keys(HUD_STATES))
  expect(mounted.findAll('svg.hud')).toHaveLength(states.length)
  expect(mounted.get('[data-state="silent"] .tag').text()).toBe('last heard')
  expect(mounted.get('[data-state="flying"] p').text()).toBe('In flight')
})

it('flies the vehicle on a circle round home, heading along it', () => {
  const start = circleAt(0)
  const quarter = circleAt(15_000)

  expect(metresBetween(HOME, start)).toBeCloseTo(150, 0)
  expect(metresBetween(HOME, quarter)).toBeCloseTo(150, 0)
  expect([start.heading, quarter.heading]).toEqual([90, 180])
  expect(quarter.lon).toBeGreaterThan(HOME.lon)
})

it('moves the vehicle and grows its trail, until it is stopped', () => {
  vi.useFakeTimers()
  let now = 0
  const flight = demoFlight(() => now)
  now = 5000
  vi.advanceTimersByTime(200)

  expect(flight.trail.value.length).toBe(2)
  flight.stop()
  now = 10_000
  vi.advanceTimersByTime(1000)
  expect(flight.trail.value.length).toBe(2)
})

it('refuses the drawn tiles when they are switched off', async () => {
  const tiles = drawnTiles()
  tiles.enabled.value = false

  await expect(tiles.tile(1, 0, 0)).rejects.toMatchObject({ code: 'DISABLED' })
})

it('shows the map with the vehicle, its trail and home over it', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  mounted = mount(MapSample, { global: { plugins: [i18n] } })
  await flushPromises()

  expect(mounted.find('.map').exists()).toBe(true)
  expect(mounted.find('.map-vehicle').exists()).toBe(true)
  expect(mounted.find('.map-home').exists()).toBe(true)
})
