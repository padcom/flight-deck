import { expect, it } from 'vitest'
import { type Areas, NO_AREAS } from './areas'
import type { PlanItem } from './model'
import { formatPlan, parsePlan } from './planFile'

const at = (lat: number, lon = 21) => ({ lat, lon })
const ITEM = { frame: 3, p1: 0, p2: 0, p3: 0, p4: null, autocontinue: true }
const ITEMS: PlanItem[] = [
  { ...ITEM, id: 1, command: 22, lat: null, lon: null, alt: 20 },
  { ...ITEM, id: 2, command: 16, ...at(52), alt: 30 },
  { ...ITEM, id: 3, command: 177, frame: 2, p1: 2, p2: 5, lat: null, lon: null, alt: null },
]
const AREAS: Areas = {
  ...NO_AREAS, returnPoint: at(1, 2), rally: [{ ...at(52), alt: 30 }],
  fences: [
    { shape: 'polygon', kind: 'exclusion', points: [at(52), at(53), at(52, 22)] },
    { shape: 'circle', kind: 'inclusion', centre: at(52.5), radius: 40 },
  ],
}

it('reads the plan it writes', () => {
  const plan = parsePlan(formatPlan(ITEMS, AREAS, { ...at(50), alt: 100 }))
  expect(plan.items.map((item, i) => ({ ...item, id: i + 1 }))).toEqual(ITEMS)
  expect(plan.areas).toEqual(AREAS)
  expect(plan).toMatchObject({ home: { ...at(50), alt: 100 }, skipped: 0 })
  expect(parsePlan(formatPlan([], NO_AREAS, null)).items).toEqual([])
})

it("reads a survey's items and the jumps of QGroundControl, and leaves what it cannot take", () => {
  const simple = (doJumpId: number, command = 16) => ({
    type: 'SimpleItem', command, frame: 3, doJumpId, params: [5, 0, 0, null, 52, 21, 9],
  })
  const file = {
    fileType: 'Plan', mission: {
      items: [
        { type: 'ComplexItem', TransectStyleComplexItem: { Items: [simple(5), simple(6)] } },
        { type: 'ComplexItem' },
        simple(9, 177),
      ],
    },
  }
  const { items, skipped } = parsePlan(JSON.stringify(file))
  expect(items.map(({ command, p1 }) => [command, p1])).toEqual([[16, 5], [16, 5], [177, 1]])
  expect(skipped).toBe(1)
  expect(() => parsePlan('{')).toThrow()
  expect(() => parsePlan('{"fileType":"Mission"}')).toThrow()
})
