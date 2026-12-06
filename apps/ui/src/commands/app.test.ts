// The application's commands: the palette.
import { defaultBindings } from '@flight-deck/commands'
import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

it('shows and hides the palette, on Ctrl+K by default, and is not listed in it', async () => {
  const { registry, palette } = testRegistry(testContext())
  await registry.invoke('app.palette')
  expect(palette.open.value).toBe(true)
  await registry.invoke('app.palette')
  expect(palette.open.value).toBe(false)
  expect(defaultBindings(registry.list())).toContainEqual({ id: 'app.palette', args: {}, chord: 'Ctrl+K', scope: 'global' })
  expect(registry.get('app.palette')?.listed).toBe(false)
})
