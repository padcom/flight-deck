// The docking layout's commands: they act on the layout on the screen, and say why they can't.
import { expect, it } from 'vitest'
import type { DockHandle } from '../flight/dock'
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
  ctx.screen.value = 'setup'
  await expect(registry.invoke('view.popOut', { panel: 'hud' })).resolves.toMatchObject({ reasonKey: 'flight.reason.notShown' })
})

it('puts back only a panel that is out, from any screen, and does not pop it out again', async () => {
  const ctx = testContext()
  const { handle, asked } = noting(['hud'])
  ctx.dock.handle.value = handle
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('view.popOut', { panel: 'hud' })).resolves.toMatchObject({ reasonKey: 'flight.reason.isOut' })
  await expect(registry.invoke('view.dock', { panel: 'map' })).resolves.toMatchObject({ reasonKey: 'flight.reason.notOut' })
  ctx.screen.value = 'config'
  await registry.invoke('view.dock', { panel: 'hud' })
  expect(asked).toEqual(['dockBack hud'])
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
  expect(registry.get('view.popOut')!.entries!(ctx)).toMatchObject(['map', 'hud', 'tabs'].map(panel => ({ args: { panel } })))
  expect(registry.get('view.resize')!.entries!(ctx)).toHaveLength(12)
})
