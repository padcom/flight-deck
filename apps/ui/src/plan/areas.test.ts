// The fences, rally points and polygon as they are edited.
import { expect, it } from 'vitest'
import { createAreasState } from './areas'

const at = (lat: number) => ({ lat, lon: 21 })

it('draws a polygon fence corner by corner, moves a corner and takes it all out', () => {
  const state = createAreasState()
  state.beginFence('inclusion')
  expect(state.sound.value).toBe(false);
  [1, 2, 3].forEach(lat => state.clickAt(at(lat), 0))
  expect(state.sound.value).toBe(true)
  state.move('fence.0.1', { lat: 5.123456789, lon: 6 })
  expect(state.areas.value.fences).toEqual([
    { shape: 'polygon', kind: 'inclusion', points: [at(1), { lat: 5.1234568, lon: 6 }, at(3)] },
  ]);
  [0, 0, 0].forEach(() => state.remove('fence.0.0'))
  expect(state.areas.value.fences).toEqual([])
})

it('puts one circle where the map is clicked', () => {
  const state = createAreasState()
  state.drawing.value = { what: 'circle', kind: 'exclusion' }
  state.clickAt(at(1), 0)
  state.clickAt(at(2), 0)
  expect(state.areas.value.fences).toEqual([{ shape: 'circle', kind: 'exclusion', centre: at(1), radius: 50 }])
  state.remove('fence.0.0')
  expect(state.areas.value.fences).toEqual([])
})

it('puts rally points at an altitude, and corners in the polygon', () => {
  const state = createAreasState()
  state.drawing.value = { what: 'rally' }
  state.clickAt(at(1), 25)
  state.move('rally.0', at(3))
  state.drawing.value = { what: 'polygon' }
  state.clickAt(at(2), 25)
  expect(state.areas.value).toMatchObject({ rally: [{ ...at(3), alt: 25 }], polygon: [at(2)] })
  expect(state.handles.value.map(handle => handle.id)).toEqual(['rally.0', 'polygon.0'])
})

it('takes changes back and does them again', () => {
  const state = createAreasState()
  state.change({ polygon: [at(1)] })
  state.change({ polygon: [at(1), at(2)] })
  state.undo()
  expect(state.areas.value.polygon).toEqual([at(1)])
  state.redo()
  expect(state.areas.value.polygon).toHaveLength(2)
  state.undo()
  state.undo()
  state.undo()
  expect([state.areas.value.polygon, state.canUndo.value, state.canRedo.value]).toEqual([[], false, true])
  state.change({ polygon: [at(9)] })
  expect(state.canRedo.value).toBe(false)
})

it('puts a corner in on an edge', () => {
  const state = createAreasState()
  state.change({
    polygon: [{ lat: 0, lon: 0 }, { lat: 0, lon: 2 }],
    fences: [{ shape: 'polygon', kind: 'inclusion', points: [{ lat: 0, lon: 0 }, { lat: 0, lon: 4 }, { lat: 4, lon: 0 }] }],
  })
  expect(state.edges.value.map(({ id, lat, lon }) => [id, lat, lon])).toEqual([
    ['fence.0.0', 0, 2], ['fence.0.1', 2, 2], ['fence.0.2', 2, 0], ['polygon.0', 0, 1], ['polygon.1', 0, 1],
  ])
  state.insert('fence.0.0', { lat: 1, lon: 1 })
  state.insert('polygon.1', { lat: 3, lon: 3 })
  expect(state.areas.value.polygon[2]).toEqual({ lat: 3, lon: 3 })
  expect(state.areas.value.fences[0]).toMatchObject({ points: [{ lat: 0 }, { lat: 1 }, { lon: 4 }, { lat: 4 }] })
})
