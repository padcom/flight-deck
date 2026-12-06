// The parameter list's commands: the search's key, going from pane to pane, taking a change out; and the write that settles
// what is typed first.
import { defaultBindings } from '@flight-deck/commands'
import { expect, it } from 'vitest'
import type { Pane, PaneHandle } from '../config/paramList'
import { FULL_LIST_PAGE } from '../config/paramList'
import { PARAMS_SCOPE, nextPane } from './paramList'
import { connectTo, heard, testContext, testRegistry } from './testing'

/**
 * Panes that note what they are asked.
 *
 * @param noted where the asks are noted
 * @param at the pane with the focus
 * @returns the handle
 */
function notingPanes(noted: string[], at: Pane | null = null): PaneHandle {
  return {
    focus: pane => noted.push(`focus ${pane}`),
    current: () => at,
    typing: () => at === 'editor',
    settle: () => noted.push('settle'),
  }
}

it('goes round the panes forwards and backwards', () => {
  expect(nextPane(null, false)).toBe('groups')
  expect(nextPane(null, true)).toBe('editor')
  expect(nextPane('list', false)).toBe('editor')
  expect(nextPane('editor', false)).toBe('groups')
  expect(nextPane('groups', true)).toBe('editor')
})

it('binds Ctrl+/, F6, Shift+F6 and Mod+Enter in the parameter list\'s scope, not Ctrl+K', () => {
  const { registry } = testRegistry(testContext())
  const keys = defaultBindings(registry.list()).filter(b => b.scope === PARAMS_SCOPE).map(b => [b.id, b.chord, b.args])
  expect(keys).toEqual([
    ['params.write', 'Mod+Enter', {}],
    ['params.search', 'Ctrl+/', {}],
    ['params.pane', 'F6', {}],
    ['params.pane', 'Shift+F6', { backwards: true }],
  ])
})

it('goes to the search: at once when the list is shown, else shows the list and the search gets the focus there', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('params.search')
  expect([ctx.screen.value, ctx.page.value, ctx.paramList.wanted.value]).toEqual(['config', FULL_LIST_PAGE, 'search'])
  const noted: string[] = []
  ctx.paramList.panes.value = notingPanes(noted, 'list')
  await registry.invoke('params.search')
  await registry.invoke('params.pane')
  await registry.invoke('params.pane', { backwards: true })
  await registry.invoke('params.focus', { pane: 'groups' })
  expect(noted).toEqual(['focus search', 'focus editor', 'focus search', 'focus groups'])
})

it('moves the focus only while the list is shown', async () => {
  const { registry } = testRegistry(testContext())
  await expect(registry.invoke('params.focus', { pane: 'list' })).resolves
    .toEqual({ status: 'disabled', reasonKey: 'params.reason.notShown' })
})

it('takes a change out, and says when the parameter has none', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.discard', { name: 'RTL_ALT' })).resolves
    .toEqual({ status: 'disabled', reasonKey: 'setup.reason.noDraft' })
  ctx.params.edits.value = new Map([['RTL_ALT', { draft: 1500, basis: 1200, write: 'idle' }]])
  await expect(registry.invoke('params.discard', { name: 'RTL_ALT' })).resolves.toMatchObject({ status: 'done' })
  expect(ctx.calls).toEqual([{ name: 'discard' }])
})

it('writes what is typed in the value field: settled first, then every draft written', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const noted: string[] = []
  ctx.paramList.panes.value = notingPanes(noted, 'editor')
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.write')).resolves.toMatchObject({ status: 'done' })
  expect(noted).toEqual(['settle'])
  expect(ctx.calls).toEqual([{ name: 'writeAll' }])
})

it('puts a parameter on the User Params page and takes it out again', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('params.own', { name: 'RC1_MIN' })
  expect(ctx.paramList.own.value).toEqual(['RC1_MIN'])
  await registry.invoke('params.own', { name: 'RC1_MIN' })
  expect(ctx.paramList.own.value).toEqual([])
})
