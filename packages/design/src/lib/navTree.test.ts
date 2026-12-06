import { expect, it } from 'vitest'
import { type NavNode, navRows } from './navTree'

/** Two groups, the first with two places under it. */
const TREE: NavNode[] = [
  {
    id: 'mand', label: 'Mandatory Hardware',
    children: [{ id: 'compass', label: 'Compass' }, { id: 'radio', label: 'Radio Calibration' }],
  },
  { id: 'opt', label: 'Optional Hardware', children: [{ id: 'sik', label: 'Sik Radio' }] },
  { id: 'planner', label: 'Planner' },
]

/**
 * The rows as `depth id`.
 *
 * @param query the search
 * @returns the rows
 */
const shown = (query: string): string[] => navRows(TREE, query).map(row => `${row.depth} ${row.id}`)

it('lists every place, in order, with its depth, without a search', () => {
  expect(shown('')).toEqual(['0 mand', '1 compass', '1 radio', '0 opt', '1 sik', '0 planner'])
})

it('keeps the places that match, with the places they are in, whatever the case and spaces', () => {
  expect(shown('  RADIO ')).toEqual(['0 mand', '1 radio', '0 opt', '1 sik'])
  expect(shown('plan')).toEqual(['0 planner'])
})

it('keeps every place under a place that matches', () => {
  expect(shown('optional')).toEqual(['0 opt', '1 sik'])
})

it('keeps nothing when nothing matches', () => {
  expect(shown('gimbal')).toEqual([])
})
