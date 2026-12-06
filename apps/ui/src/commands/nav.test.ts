// The screens' commands, and going to a page.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('goes to Setup, to Config and back to Flight Data, the current screen\'s command being the active one', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const active = (id: string) => registry.get(id)?.isActive?.(ctx)
  expect(active('nav.flight')).toBe(true)
  await registry.invoke('nav.setup')
  expect(ctx.screen.value).toBe('setup')
  expect(active('nav.setup')).toBe(true)
  await registry.invoke('nav.config')
  expect(ctx.screen.value).toBe('config')
  await registry.invoke('nav.flight')
  expect(ctx.screen.value).toBe('flight')
})

it('goes to a page and to its screen, and refuses one the vehicle is not shown or that does not exist', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(await registry.invoke('nav.page', { page: 'config.planner' })).toMatchObject({ status: 'done' })
  expect([ctx.screen.value, ctx.page.value]).toEqual(['config', 'config.planner'])
  expect(await registry.invoke('nav.page', { page: 'config.geofence' }))
    .toEqual({ status: 'disabled', reasonKey: 'setup.reason.notShown' })
  connectTo(ctx, heard(false))
  await registry.invoke('nav.page', { page: 'config.geofence' })
  expect([ctx.screen.value, ctx.page.value]).toEqual(['config', 'config.geofence'])
  expect(await registry.invoke('nav.page', { page: 'config.nope' })).toMatchObject({ status: 'invalid' })
})

it('lists one palette row per page the vehicle is shown, named with its screen', () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const rows = () => registry.get('nav.page')?.entries?.(ctx) ?? []
  expect(rows().some(row => row.args.page === 'config.geofence')).toBe(false)
  connectTo(ctx, heard(false))
  expect(rows().find(row => row.args.page === 'config.geofence')).toEqual({
    id: 'nav.page',
    args: { page: 'config.geofence' },
    label: 'cmd.nav.pageOf {"screen":"cmd.nav.config","page":"page.config.geofence"}',
  })
})
