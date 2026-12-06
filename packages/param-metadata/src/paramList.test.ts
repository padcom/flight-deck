import { expect, it } from 'vitest'
import { listParams, visibleParams } from './paramList'
import { PARAMS } from './paramList.testdata'

it('takes the parameters the app gives as the list has them: the name as the id, the kind from the type, the default', () => {
  const entries = [{ name: 'RTL_ALT', value: 1500, type: 'INT32' }, { name: 'WPNAV_SPEED', value: 1000, type: 'REAL32' }]
  const listed = listParams(entries, new Map([['WPNAV_SPEED', 500]]))

  expect(listed).toEqual([
    { id: 'RTL_ALT', value: 1500, type: 'INT32', kind: 'int' },
    { id: 'WPNAV_SPEED', value: 1000, type: 'REAL32', kind: 'real', default: 500 },
  ])
  expect(listParams([])).toEqual([])
})

it('filters by name, case-insensitively and anywhere in the name, and by group', () => {
  expect(visibleParams(PARAMS, 'batt').map(p => p.id)).toEqual(['BATT_CAPACITY', 'BATT_LOW_VOLT'])
  expect(visibleParams(PARAMS, ' Batt_Low ').map(p => p.id)).toEqual(['BATT_LOW_VOLT'])
  expect(visibleParams(PARAMS, '')).toBe(PARAMS)
  expect(visibleParams(PARAMS, '   ')).toBe(PARAMS)
  expect(visibleParams(PARAMS, 'NOPE')).toEqual([])
  expect(visibleParams(PARAMS, '', 'FENCE').map(p => p.id)).toEqual(['FENCE_ENABLE', 'FENCE_RADIUS'])
})
