// The fences and rally points as the vehicle has them, and back.
import { expect, it } from 'vitest'
import { type Fence, fencesFromWire, fencesToWire, isSoundFence, rallyFromWire, rallyToWire } from './areas'

const at = (lat: number, lon = 21) => ({ lat, lon })
const FENCES: Fence[] = [
  { shape: 'polygon', kind: 'inclusion', points: [at(52), at(53), at(52, 22)] },
  { shape: 'polygon', kind: 'inclusion', points: [at(50), at(51), at(50, 22), at(49)] },
  { shape: 'circle', kind: 'exclusion', centre: at(52.5), radius: 40 },
]

it('writes the fences as the vehicle takes them', () => {
  const items = fencesToWire({ fences: FENCES, returnPoint: at(1, 2) })
  expect(items.map(item => [item.command, item.p1])).toEqual([
    [5000, 0], [5001, 3], [5001, 3], [5001, 3], [5001, 4], [5001, 4], [5001, 4], [5001, 4], [5004, 40],
  ])
  expect(items[1]).toMatchObject({ x: 520_000_000, y: 210_000_000, frame: 0 })
})

it('reads the same fences back', () => {
  const areas = { fences: FENCES, returnPoint: at(1, 2) }
  expect(fencesFromWire(fencesToWire(areas))).toEqual(areas)
  expect(fencesFromWire([])).toEqual({ fences: [], returnPoint: null })
})

it('reads a polygon that says it has more corners than there are', () => {
  const items = fencesToWire({ fences: FENCES, returnPoint: null })
  const { fences } = fencesFromWire(items.slice(0, 2).concat(items.at(-1)!))
  expect(fences).toEqual([{ ...FENCES[0], points: [at(52), at(53)] }, FENCES[2]])
  expect(fences.map(isSoundFence)).toEqual([false, true])
})

it('writes the rally points, above home, and reads them back', () => {
  const rally = [{ ...at(52), alt: 30 }]
  expect(rallyToWire(rally)[0]).toMatchObject({ command: 5100, frame: 3, z: 30 })
  expect(rallyFromWire(rallyToWire(rally))).toEqual(rally)
})
