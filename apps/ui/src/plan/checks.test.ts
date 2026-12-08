// Where the mission should not go, how long it takes, and what it takes of the battery.
import type { ParamEntry } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { ref, shallowRef } from 'vue'
import { unknownVehicle } from '../backend/vehicle'
import type { MapLayer } from '../map/layers'
import { createAreasState } from './areas'
import { createChecks, landingProblems, limitsOf, zonesOf } from './checks'
import { batteryUsed, paceOf, paceSetting, timeText } from './pace'
import { createPlanState } from './state'

/**
 * Parameters.
 *
 * @param values their values
 * @returns them, as they are kept
 */
function params(values: Record<string, number>): ReadonlyMap<string, ParamEntry> {
  return new Map(Object.entries(values).map(([name, value]) => [name, { name, value } as ParamEntry]))
}

const SQUARE = [{ lat: 51, lon: 20 }, { lat: 53, lon: 20 }, { lat: 53, lon: 20.5 }, { lat: 51, lon: 20.5 }]

it('knows the limits the vehicle has', () => {
  const fence = { FENCE_ENABLE: 1, FENCE_TYPE: 7, FENCE_ALT_MAX: 100, FENCE_RADIUS: 300, FENCE_OPTIONS: 2 }
  expect(limitsOf(params(fence))).toEqual({ top: 100, radius: 300, union: true })
  expect(limitsOf(params({ ...fence, FENCE_TYPE: 4, FENCE_OPTIONS: 1 }))).toEqual({ top: null, radius: null, union: false })
  expect(limitsOf(params({ ...fence, FENCE_ENABLE: 0 }))).toMatchObject({ top: null, radius: null })
})

it('warns of fences and zones as they are drawn', () => {
  const [plan, areas] = [createPlanState(), createAreasState()]
  const layers = ref<MapLayer[]>([])
  plan.checks.value = createChecks({
    plan, areas, layers, params: { values: shallowRef(params({ WP_LOITER_RAD: 60 })) }, vehicle: { state: ref(unknownVehicle()) },
  })
  const keys = (): string[] => plan.problems.value.map(({ key }) => key).filter(key => key !== 'noTakeoff')
  plan.addAt(52, 21)
  expect(keys()).toEqual([])
  areas.change({ fences: [{ shape: 'polygon', kind: 'inclusion', points: SQUARE }] })
  expect(keys()).toEqual(['fenceOut'])
  plan.addAt(52, 20.2)
  expect(keys()).toEqual(['fenceOut', 'fenceOut'])
  areas.undo()
  layers.value = [{ name: 'a.txt', noFly: false, airspace: true, shapes: [{ closed: true, name: 'CTR', points: SQUARE }] }]
  expect(plan.problems.value.at(-1)).toMatchObject({ level: 'warning', params: { zone: 'CTR' } })
  plan.home.value = { lat: 52, lon: 20.1, alt: 100 }
  expect(keys()).toEqual(['airspace', 'airspace'])
})

it('warns of a landing a Plane does not arm with', () => {
  const plan = createPlanState()
  plan.add(189)
  const found = (value: number) => landingProblems(plan.plan.value, params({ RTL_AUTOLAND: value }))
  expect(found(0)).toMatchObject([{ key: 'landStart', params: { number: 1 } }])
  expect([found(1), landingProblems(plan.plan.value, params({}))]).toEqual([[], []])
})

it('has the zones of the layers that are zones', () => {
  const shapes = [{ closed: true, points: SQUARE }, { closed: false, points: SQUARE }]
  const layers = [{ name: 'a', noFly: true, shapes }, { name: 'b', noFly: false, shapes }]
  expect(zonesOf(layers).map(({ name }) => name)).toEqual(['a'])
})

it('knows how fast the vehicle flies', () => {
  expect(paceOf(params({ WPNAV_SPEED: 800, WPNAV_SPEED_UP: 300, WPNAV_SPEED_DN: 200 }), 5))
    .toEqual({ speed: 8, up: 3, down: 2, loiter: 50, fixedWing: false })
  expect(paceOf(params({ AIRSPEED_CRUISE: 15, WP_LOITER_RAD: -80 }), 5)).toMatchObject({ speed: 15, loiter: 80, fixedWing: true })
  expect(paceOf(params({ WPNAV_SPEED: 0 }), 0)).toMatchObject({ speed: 0.1 })
})

it('says what it takes of the battery', () => {
  expect(batteryUsed(600, 15, 5000)).toBe(50)
  expect([batteryUsed(600, 0, 5000), batteryUsed(600, 15, 0)]).toEqual([null, null])
  expect([timeText(59.6), timeText(605)]).toEqual(['1:00', '10:05'])
  expect([paceSetting({ speed: 7 }), paceSetting({ speed: 'x' })]).toEqual([{ speed: 7, current: 0, capacity: 0 }, undefined])
})
