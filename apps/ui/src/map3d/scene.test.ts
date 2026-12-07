// What the 3D map shows.
import { expect, it, vi } from 'vitest'
import { type Scene, labelsOf, matrixOf, paint } from './scene'

const origin = { lat: 52, lon: 21, base: 100 }
const here = { lat: 52, lon: 21, alt: 150 }
const scene: Scene = {
  target: here, vehicle: { ...here, roll: 0, pitch: 0, yaw: 0 }, flown: [here], mission: [here, { ...here, lat: 51 }],
}

it('draws the ground, the lines and the vehicle', () => {
  const painter = { paintGround: vi.fn(), paintLine: vi.fn(), paintVehicle: vi.fn() }
  const camera = { heading: 0, tilt: 30, distance: 200 }
  const drawing = { origin, matrix: matrixOf(scene, origin, camera, 2), distance: 200 }
  paint(painter, scene, drawing)
  expect(painter.paintLine).toHaveBeenCalledTimes(4)
  expect(painter.paintVehicle).toHaveBeenCalledOnce()
  paint(painter, { ...scene, vehicle: null }, drawing)
  expect(painter.paintVehicle).toHaveBeenCalledOnce()
  // The first is in the middle; the second, 111 km behind, isn't seen.
  const labels = labelsOf(scene, drawing, { width: 400, height: 200 })
  expect(labels.map(({ number, x, y }) => [number, Math.round(x), Math.round(y)])).toEqual([[1, 200, 100]])
})
