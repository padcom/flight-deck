import { expect, it } from 'vitest'
import { createPlanState } from './state'
import { createVerified } from './verify'

it('keeps heights over the ground, when that is wanted', async () => {
  const state = createPlanState()
  const verified = createVerified({
    state, home: () => ({ lat: 0, lon: 0 }), heights: places => Promise.resolve(places.map(({ lat }) => 100 + lat * 10)),
  })
  state.addAt(2, 3)
  await verified.added()
  expect(state.plan.value.items[0]!.alt).toBe(20)
  state.verify.value = true
  await verified.added()
  expect(state.plan.value.items[0]!.alt).toBe(40)
  const { id } = state.plan.value.items[0]!
  const moved = verified.moving(id)
  state.placeItem(id, 1, 3, false)
  await moved()
  expect(state.plan.value.items[0]!.alt).toBe(30)
})

it('moves, changes and takes out the marked items together', () => {
  const state = createPlanState()
  const all = [[1, 1], [2, 2], [3, 3]] as const
  all.forEach(([lat, lon]) => state.addAt(lat, lon))
  const ids = state.plan.value.items.map(({ id }) => id)
  state.mark(ids.slice(0, 1))
  state.toggleMark(ids[1]!)
  state.placeItem(ids[0]!, 1.5, 1, false)
  expect(state.plan.value.items.map(({ lat }) => lat)).toEqual([1.5, 2.5, 3])
  state.changeEach(({ alt }) => ({ alt: alt! + 5 }), 'plan.edit.altitudes')
  expect(state.plan.value.items.map(({ alt }) => alt)).toEqual([25, 25, 20])
  state.remove()
  expect(state.plan.value.items.map(({ id }) => id)).toEqual([ids[2]])
  state.undo()
  state.undo()
  state.undo()
  expect(state.plan.value.items.map(({ lat, alt }) => [lat, alt])).toEqual([[1, 20], [2, 20], [3, 20]])
})
