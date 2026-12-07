import { expect, it } from 'vitest'
import { type PlanItem, emptyPlan } from './model'
import { curveTo, jumpsOf, legsOf, loitersOf, marksOf, overGround, splinesOf } from './route'

/**
 * An item.
 *
 * @param id its id
 * @param fields what it has
 * @returns the item
 */
function item(id: number, fields: Partial<PlanItem>): PlanItem {
  return { id, command: 16, frame: 3, lat: null, lon: null, alt: null, p1: 0, p2: 0, p3: 0, p4: 0, autocontinue: true, ...fields }
}

const plan = {
  ...emptyPlan(),
  items: [
    item(1, { lat: 1, lon: 1, alt: 50 }),
    item(2, { command: 201, lat: 1.5, lon: 1.5 }),
    item(3, { command: 82, lat: 1, lon: 1.001, alt: 60 }),
    item(4, { command: 177, p1: 1, p2: 3 }),
    item(5, { command: 18, lat: 1.001, lon: 1.001, alt: 60, frame: 0, p3: -30 }),
  ],
}

it('says what is between the items', () => {
  const legs = legsOf(plan, { lat: 0.999, lon: 1 })
  expect(legs.get(1)!.distance).toBeCloseTo(111.3, 0)
  expect(legs.get(1)).toMatchObject({ bearing: 0 })
  expect(legs.get(1)!.gradient).toBeCloseTo(44.9, 0)
  expect(legs.get(3)!.bearing).toBeCloseTo(90)
  expect(legs.get(5)!.gradient).toBeNull()
  expect(legs.has(2)).toBe(false)
  expect(legsOf(plan, null).has(1)).toBe(false)
})

it('finds what is drawn besides the route', () => {
  expect(marksOf(plan)).toEqual([{ id: 2, number: 2, lat: 1.5, lon: 1.5 }])
  expect(jumpsOf(plan)).toEqual([{ id: 4, from: 3, to: 1, times: 3 }])
  expect(loitersOf(plan, 80)).toMatchObject([{ id: 5, radius: 30 }])
  expect([...splinesOf(plan)]).toEqual([3])
})

it('draws a curve through a spline', () => {
  const points = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }]
  const curve = curveTo(points, 1, i => i === 1)
  expect(curve[0]).toEqual({ x: 0, y: 0 })
  expect(curve.at(-1)).toEqual({ x: 10, y: 10 })
  expect(curve[12]!.y).toBeGreaterThan(curve[12]!.x)
  expect(curveTo(points, 2, i => i === 1)).toEqual([points[1], points[2]])
})

it('keeps a height over the ground in the frame of the item', () => {
  expect(overGround(item(1, { alt: 50 }), 130, 100)).toBe(80)
  expect(overGround(item(1, { alt: 50, frame: 0 }), 130, 100)).toBe(180)
  expect(overGround(item(1, { alt: 50, frame: 10 }), 130, 100)).toBe(50)
  expect(overGround(item(1, {}), 130, 100)).toBeNull()
})
