import { expect, it } from 'vitest'
import { moved, priorityRows } from './compassPriority'

it('lists the compasses in their order, and moves them', () => {
  const values: Record<string, number> = {
    COMPASS_PRIO1_ID: 97_539, COMPASS_PRIO2_ID: 131_874, COMPASS_DEV_ID: 97_539, COMPASS_DEV_ID2: 5,
  }
  const { rows, placed } = priorityRows(name => values[name])
  expect(rows.map(({ id, found }) => [id, found])).toEqual([[97_539, true], [131_874, false], [5, true]])
  expect(placed).toBe(2)
  expect(moved([1, 2], 2, 0)).toEqual([2, 1, 0])
  expect(moved([1, 2], 3, 2)).toEqual([1, 2, 3])
  expect(moved([1, 2, 3], 1, -1)).toEqual([2, 3, 0])
})
