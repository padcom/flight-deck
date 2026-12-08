import { expect, it } from 'vitest'
import { rehearsalNow } from './rehearsal'
import { heard, testContext } from './testing'

it('rehearses with the vehicle that is connected', () => {
  const ctx = testContext()
  expect(rehearsalNow(ctx)).toEqual({})
  ctx.vehicle.state.value = heard(false)
  expect(rehearsalNow(ctx)).toEqual({ kind: 'copter' })
  ctx.vehicle.state.value = { ...heard(false), heartbeat: { ...heard(false).heartbeat!, type: 5 } }
  expect(rehearsalNow(ctx)).toEqual({})
})
