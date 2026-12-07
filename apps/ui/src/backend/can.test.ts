import { expect, it } from 'vitest'
import { canText, canTyped } from './can'

it("keeps a node's parameters in a file, and takes those it has from one", () => {
  const params = [{ name: 'GPS_TYPE', kind: 'int' as const, value: 1 }, { name: 'LABEL', kind: 'text' as const, value: 'abc' }]
  expect(canText(params, new Map([['LABEL', 'x,y']]))).toBe('GPS_TYPE,1\nLABEL,x,y\n')
  expect(canTyped('# of a node\nGPS_TYPE,9\r\nLABEL,x,y\nOTHER,1\n', params)).toEqual([['GPS_TYPE', 9], ['LABEL', 'x,y']])
  expect(canTyped('GPS_TYPE,what\n', params)).toEqual([])
})
