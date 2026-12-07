// The arithmetic of the 3D map.
import { expect, it } from 'vitest'
import { multiply, perspective, placed, seen, shifted, view } from './matrix'

it('looks at a place from behind it', () => {
  const camera = { heading: 90, tilt: 30, distance: 100 }
  const matrix = multiply(perspective(1, 1, 1000), view([10, 20, 30], camera))
  const [x, y, depth] = seen(matrix, [10, 20, 30])
  expect(seen(shifted(matrix, 0.5, 0.25), [10, 20, 30])[0]).toBeCloseTo(0.5)
  expect([x, y, depth].map(value => Math.round(value * 1000) / 1000 + 0)).toEqual([0, 0, 100])
  // Looking east, what is south is on the right, what is above is up, and what is farther east is farther.
  expect(seen(matrix, [10, 10, 30])[0]).toBeGreaterThan(0)
  expect(seen(matrix, [10, 20, 40])[1]).toBeGreaterThan(0)
  expect(seen(matrix, [50, 20, 30])[2]).toBeGreaterThan(100)
})

it('turns a vehicle', () => {
  const at = (turned: object, point: readonly [number, number, number]): number[] => {
    const m = placed([0, 0, 0], { roll: 0, pitch: 0, yaw: 0, ...turned }, 1)

    return [0, 1, 2].map(i => Math.round((m[i]! * point[0] + m[i + 4]! * point[1] + m[i + 8]! * point[2]) * 100) / 100 + 0)
  }
  expect(at({}, [1, 0, 0])).toEqual([0, 1, 0])
  expect(at({ yaw: 90 }, [1, 0, 0])).toEqual([1, 0, 0])
  expect(at({ pitch: 90 }, [1, 0, 0])).toEqual([0, 0, 1])
  expect(at({ roll: 90 }, [0, 1, 0])).toEqual([0, 0, -1])
})
