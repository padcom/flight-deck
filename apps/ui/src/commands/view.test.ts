// The docking layout's commands: they act on the layout on the screen, and say why they can't.
import { expect, it } from 'vitest'
import { type DockHandle, FLIGHT_PANELS, OPEN_PANELS } from '../flight/dock'
import { testContext, testRegistry } from './testing'

/**
 * A layout that notes what it is asked.
 *
 * @param out the panels in windows of their own
 * @param opens whether a window opens
 * @returns the layout, and what it was asked
 */
function noting(out: string[] = [], opens = true): { handle: DockHandle, asked: string[] } {
  const asked: string[] = []
  const note = (...words: string[]): void => {
    asked.push(words.join(' '))
  }

  return {
    asked,
    handle: {
      poppedOut: out,
      popOut: panel => {
        note('popOut', panel)

        return Promise.resolve(opens)
      },
      show: panel => note('show', panel),
      close: panel => note('close', panel),
      dockBack: panel => note('dockBack', panel),
      resize: (panel, change) => note('resize', panel, change),
      reset: () => note('reset'),
    },
  }
}

it('pops a panel out, resizes one and resets the layout, on Flight Data', async () => {
  const ctx = testContext()
  const { handle, asked } = noting()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('view.reset')).resolves.toMatchObject({ reasonKey: 'flight.reason.notShown' })
  ctx.dock.handle.value = handle
  await registry.invoke('view.popOut', { panel: 'hud' })
  await registry.invoke('view.resize', { panel: 'map', change: 'wider' })
  await registry.invoke('view.reset')
  expect(asked).toEqual(['popOut hud', 'resize map wider', 'reset'])
  expect(ctx.pushed).toEqual([])
  await ctx.go('setup')
  await expect(registry.invoke('view.popOut', { panel: 'hud' })).resolves.toMatchObject({ reasonKey: 'flight.reason.notShown' })
})

it('puts back only a panel that is out, from any screen, and does not pop it out again', async () => {
  const ctx = testContext()
  const { handle, asked } = noting(['hud'])
  ctx.dock.handle.value = handle
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('view.popOut', { panel: 'hud' })).resolves.toMatchObject({ reasonKey: 'flight.reason.isOut' })
  await expect(registry.invoke('view.dock', { panel: 'map' })).resolves.toMatchObject({ reasonKey: 'flight.reason.notOut' })
  await ctx.go('config')
  await registry.invoke('view.dock', { panel: 'hud' })
  expect(asked).toEqual(['dockBack hud'])
})

it('closes a panel, says that a closed one is, and shows it from any screen', async () => {
  const ctx = testContext()
  const { handle, asked } = noting()
  ctx.dock.handle.value = handle
  const { registry } = testRegistry(ctx)
  await registry.invoke('view.close', { panel: 'status' })
  ctx.dock.layout.value = { panels: { map: {}, quick: {} } }
  expect(ctx.dock.open.value).toEqual(['map', 'quick'])
  await expect(registry.invoke('view.close', { panel: 'status' })).resolves.toMatchObject({ reasonKey: 'flight.reason.closed' })
  await expect(registry.invoke('view.popOut', { panel: 'hud' })).resolves.toMatchObject({ reasonKey: 'flight.reason.closed' })
  await ctx.go('config')
  await registry.invoke('view.show', { panel: 'status' })
  expect(ctx.screen.value).toBe('flight')
  expect(asked).toEqual(['close status', 'show status'])
})

it('takes a layout of other panels for the default one', () => {
  const ctx = testContext()
  ctx.dock.layout.value = { panels: { map: {}, tabs: {} } }
  expect(ctx.dock.open.value).toEqual(FLIGHT_PANELS.filter(panel => OPEN_PANELS.includes(panel)))
})

it('tells the user when the window did not open', async () => {
  const ctx = testContext()
  ctx.dock.handle.value = noting([], false).handle
  await testRegistry(ctx).registry.invoke('view.popOut', { panel: 'map' })
  expect(ctx.pushed).toMatchObject([{ id: 'view.popOutFailed', severity: 'error' }])
})

it('lists a palette row per panel, and per panel and change', () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.get('view.popOut')!.entries!(ctx)).toMatchObject(FLIGHT_PANELS.map(panel => ({ args: { panel } })))
  expect(registry.get('view.resize')!.entries!(ctx)).toHaveLength(FLIGHT_PANELS.length * 4)
})
