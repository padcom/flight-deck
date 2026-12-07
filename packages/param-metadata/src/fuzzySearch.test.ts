import { expect, it } from 'vitest'
import { buildIndex, search } from './paramSearch'

const index = buildIndex(['FENCE_ENABLE', 'FENCE_RADIUS', 'FENCE_OFFSET', 'RTL_ALT'], new Map([
  ['RTL_ALT', { description: 'Not fencoff at all' }],
]))

it('finds a name by its letters in their order, before what only the description says', () => {
  expect(search(index, 'fencoff').map(hit => hit.id)).toEqual(['FENCE_OFFSET', 'RTL_ALT'])
  expect(search(index, 'fenc rad').map(hit => hit.id)).toEqual(['FENCE_RADIUS'])
  expect(search(index, 'rtlalt')[0]).toEqual({ id: 'RTL_ALT', reason: 'name' })
})
