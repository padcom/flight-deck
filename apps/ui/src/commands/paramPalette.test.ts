// The parameters in the palette: found by their letters, and shown in the Full Parameter List.
import type { ParamEntry } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { FULL_LIST_PAGE } from '../config/paramList'
import { paramProvider } from './paramPalette'
import { testContext, testRegistry } from './testing'

/**
 * A context whose vehicle has some parameters.
 *
 * @returns the context
 */
function withParams() {
  const ctx = testContext()
  ctx.params.values.value = new Map(['FENCE_RADIUS', 'FENCE_OFFSET', 'RTL_ALT'].map(name => [name, { name } as ParamEntry]))

  return ctx
}

it('finds parameters by their letters, the starred first, and those there are of the recent ones', () => {
  const ctx = withParams()
  const provider = paramProvider(ctx)
  expect(provider.search('fencoff').map(entry => entry.label)).toEqual(['FENCE_OFFSET'])
  ctx.paramList.favourites.value = ['FENCE_RADIUS']
  expect(provider.search('fence').map(entry => entry.label)).toEqual(['FENCE_RADIUS', 'FENCE_OFFSET'])
  expect(provider.resolve({ name: 'RTL_ALT' })).toMatchObject({ id: 'params.select', label: 'RTL_ALT' })
  expect(provider.resolve({ name: 'GONE' })).toBeNull()
})

it('shows the one chosen, whatever the list was filtered by', async () => {
  const ctx = withParams()
  const { registry } = testRegistry(ctx)
  ctx.paramList.query.value = 'rtl'
  await registry.invoke('params.select', { name: 'FENCE_OFFSET' })
  expect([ctx.screen.value, ctx.page.value]).toEqual(['config', FULL_LIST_PAGE])
  expect([ctx.paramList.selected.value, ctx.paramList.query.value]).toEqual(['FENCE_OFFSET', ''])
  expect(registry.availability('params.select', { name: 'GONE' })).toMatchObject({ enabled: false })
})
