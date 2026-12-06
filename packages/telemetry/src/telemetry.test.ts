// The frame: written by the backend's writer, sent as a copy, read by the UI's reader.
import { expect, it } from 'vitest'
import { FRAME_LENGTH, FRAME_SLOTS, FrameReader, FrameWriter, isFrame, vehicleOf } from './index'

const ATTITUDE = { roll: 10, pitch: -5, yaw: 270, rollSpeed: 1, pitchSpeed: 2, yawSpeed: 3, at: 1000 }
const POSITION = { lat: 52.2, lon: 21, altMsl: 120, altRel: 20, vn: 1, ve: 2, vd: -0.5, heading: null, at: 1100 }
const HUD = { airspeed: 5, groundspeed: 4, climb: 0.5, throttle: 45, heading: 90, at: 1200 }

it('writes a vehicle\'s parts into its slot, and reads them back from a copy', () => {
  const writer = new FrameWriter(() => 2000)
  expect(writer.take()).toBeNull()
  writer.write(3, 'attitude', ATTITUDE)
  writer.write(3, 'position', POSITION)
  const frame = writer.take()!
  expect(frame).toHaveLength(FRAME_LENGTH)
  expect(isFrame(frame)).toBe(true)
  expect(writer.take()).toBeNull()
  expect(vehicleOf(frame, 3)).toEqual({ system: 3, seq: 2, at: 2000, attitude: ATTITUDE, position: POSITION, hud: null })
  expect(vehicleOf(frame, 4)).toBeNull()
})

it('gives each vehicle its own slot, as many as there are, and frees them', () => {
  const writer = new FrameWriter()
  const systems = Array.from({ length: FRAME_SLOTS + 1 }, (_, i) => i + 1)
  const written = systems.map(system => writer.write(system, 'hud', HUD))
  expect(written).toEqual([...systems.slice(1).map(() => true), false])
  const reader = new FrameReader()
  reader.take(writer.take())
  expect(reader.systems()).toEqual(systems.slice(0, FRAME_SLOTS))
  writer.remove(2)
  writer.write(9, 'hud', HUD)
  reader.take(writer.take())
  expect(reader.systems()).toEqual([1, 9, 3, 4, 5, 6, 7, 8])
  writer.clear()
  reader.take(writer.take())
  expect(`${reader.systems().length} ${reader.count()}`).toBe('0 3')
})

it('drops what is not a frame of its layout', () => {
  const reader = new FrameReader()
  const wrong = new Float64Array(FRAME_LENGTH)
  wrong[0] = 99
  expect([reader.take(wrong), reader.take(new Float64Array(3)), reader.take({ kind: 'event' }), reader.take(null)])
    .toEqual([false, false, false, false])
  expect(reader.count()).toBe(0)
})
