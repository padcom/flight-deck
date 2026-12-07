import { expect, it } from 'vitest'
import { opens, sealed } from './password'

it('keeps a password sealed', async () => {
  const kept = await sealed('secret')
  expect(kept).not.toContain('secret')
  expect([await opens('secret', kept), await opens('wrong', kept), await opens('', kept)]).toEqual([true, false, false])
  expect(await sealed('')).toBe('')
})
