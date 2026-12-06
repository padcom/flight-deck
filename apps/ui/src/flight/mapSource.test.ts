// The live map's source: the marker, the trail and home follow the store.
import { expect, it } from 'vitest'
import { nextTick, ref, shallowRef } from 'vue'
import { FrameWriter } from '@flight-deck/telemetry'
import { createFrameStore } from '../backend/frames'
import { unknownVehicle } from '../backend/vehicle'
import { liveMapSource } from './mapSource'

/**
 * A state with a position.
 *
 * @param lat its latitude
 * @param when when it came
 * @returns the state
 */
function at(lat: number, when = 1000) {
  const position = { lat, lon: 21, altMsl: 100, altRel: 10, vn: 0, ve: 0, vd: 0, heading: 45, at: when }

  return { ...unknownVehicle(), position, home: { lat: 52, lon: 21, alt: 90, at: 0 } }
}

it('marks the vehicle, draws its trail and home, and nothing without a position', async () => {
  const state = shallowRef(unknownVehicle())
  const now = ref(1500)
  const source = liveMapSource({ state }, now)
  expect(source.vehicle.value).toBeNull()
  expect(source.home.value).toBeNull()
  state.value = at(52.0001)
  await nextTick()
  state.value = at(52.0002)
  await nextTick()
  expect(source.vehicle.value).toMatchObject({ lat: 52.0002, lon: 21, heading: 45, height: 10, ageMs: 500, stale: false })
  expect(source.trail.value).toEqual([{ lat: 52.0001, lon: 21 }, { lat: 52.0002, lon: 21 }])
  expect(source.home.value).toEqual({ lat: 52, lon: 21 })
  now.value = 9000
  expect(source.vehicle.value?.stale).toBe(true)
  source.stop()
  state.value = at(52.0003)
  await nextTick()
  expect(source.trail.value).toHaveLength(2)
})

it('reads the selected vehicle\'s place from the frame path, for the marker to move at every animation frame', () => {
  const frames = createFrameStore(null)
  const selected = ref<number | null>(2)
  const source = liveMapSource({ state: shallowRef(unknownVehicle()), selected }, ref(0), frames)
  expect(source.frame!()).toBeNull()
  const writer = new FrameWriter()
  writer.write(2, 'position', { lat: 52, lon: 21, altMsl: 100, altRel: 10, vn: 0, ve: 0, vd: 0, heading: 45, at: 5 })
  frames.reader.take(writer.take())
  expect(source.frame!()).toEqual({ seq: 1, lat: 52, lon: 21, heading: 45 })
  selected.value = 1
  expect(source.frame!()).toBeNull()
})
