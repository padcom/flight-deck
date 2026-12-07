// The camera of the 3D map.
import { expect, it } from 'vitest'
import { turned } from './camera'

it('turns within its limits', () => {
  const camera = { heading: 10, tilt: 35, distance: 400 }
  expect(turned(camera, -20, 100, 1000)).toEqual({ heading: 350, tilt: 89, distance: 30_000 })
  expect(turned(camera, 5, -100, 0)).toEqual({ heading: 15, tilt: 5, distance: 30 })
})
