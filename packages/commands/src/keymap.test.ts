import { expect, it } from 'vitest'
import { type Command, ENABLED } from './command'
import {
  type Binding, type KeyPress, bindingFor, bindingProblem, bindingSlot, conflicts, defaultBindings, effectiveBindings,
  formatChord, parseChord,
} from './keymap'

/**
 * A key press.
 *
 * @param key the key
 * @param ctrlKey whether Control is down
 * @returns the press
 */
function press(key: string, ctrlKey = false): KeyPress {
  return { key, ctrlKey, altKey: false, shiftKey: false, metaKey: false }
}

const command = (id: string, extra: Partial<Command<unknown>> = {}): Command<unknown> => ({
  id, labelKey: id, groupKey: 'g', isEnabled: () => ENABLED, run: () => undefined, ...extra,
})

it('reads and writes chords in one form', () => {
  expect(formatChord(parseChord('shift+ctrl+p')!)).toBe('Ctrl+Shift+P')
  expect(formatChord(parseChord('Mod+K', true)!)).toBe('Meta+K')
  expect(formatChord(parseChord('Mod+K')!)).toBe('Ctrl+K')
  expect(formatChord(parseChord('Ctrl+Plus')!)).toBe('Ctrl+Plus')
  expect(formatChord(parseChord('f5')!)).toBe('F5')
  expect(parseChord('Hyper+K')).toBeNull()
  expect(parseChord('Ctrl+')).toBeNull()
})

it('applies the user\'s overrides to the defaults: changed, removed and added keys', () => {
  const commands = [
    command('app.palette', { keys: [{ chord: 'Ctrl+K' }] }),
    command('vehicle.mode', { keys: [{ chord: 'Ctrl+L', args: { mode: 'LOITER' } }] }),
  ]
  const defaults = defaultBindings(commands)
  const added: Omit<Binding, 'chord'> = { id: 'nav.plan', args: {}, scope: 'global' }
  const overrides = {
    [bindingSlot({ id: 'app.palette', args: {}, scope: 'global' })]: 'Ctrl+P',
    [bindingSlot({ id: 'vehicle.mode', args: { mode: 'LOITER' }, scope: 'global' })]: null,
    [bindingSlot(added)]: 'F2',
  }
  const bindings = effectiveBindings(defaults, overrides, new Map([[bindingSlot(added), added]]))
  expect(bindings.map(b => `${b.id}=${b.chord}`)).toEqual(['app.palette=Ctrl+P', 'nav.plan=F2'])
})

it('finds conflicts in a scope, not across scopes', () => {
  const bindings: Binding[] = [
    { id: 'a', args: {}, chord: 'Ctrl+D', scope: 'global' },
    { id: 'b', args: {}, chord: 'ctrl+d', scope: 'global' },
    { id: 'c', args: {}, chord: 'Ctrl+D', scope: 'plan.table' },
  ]
  expect(conflicts(bindings).map(c => c.bindings.map(b => b.id).join(','))).toEqual(['a,b'])
})

it('lets the most specific scope win, and keeps unmodified keys out of text fields', () => {
  const bindings: Binding[] = [
    { id: 'global.delete', args: {}, chord: 'Delete', scope: 'global' },
    { id: 'plan.delete', args: {}, chord: 'Delete', scope: 'plan.table' },
    { id: 'app.palette', args: {}, chord: 'Ctrl+K', scope: 'global' },
  ]
  expect(bindingFor(bindings, press('Delete'), { scopes: ['plan.table', 'plan'], typing: false })?.id).toBe('plan.delete')
  expect(bindingFor(bindings, press('Delete'), { scopes: ['map'], typing: false })?.id).toBe('global.delete')
  expect(bindingFor(bindings, press('Delete'), { scopes: [], typing: true })).toBeNull()
  expect(bindingFor(bindings, press('k', true), { scopes: [], typing: true })?.id).toBe('app.palette')
})

it('binds dangerous commands only to keys with a modifier', () => {
  const reboot = command('vehicle.reboot', { dangerous: true })
  expect(bindingProblem(reboot, 'R')).toBe('keys.dangerousNeedsModifier')
  expect(bindingProblem(reboot, 'Shift+R')).toBe('keys.dangerousNeedsModifier')
  expect(bindingProblem(reboot, 'Ctrl+Alt+R')).toBeNull()
  expect(bindingProblem(command('nav.plan'), 'F2')).toBeNull()
  expect(bindingProblem(command('nav.plan'), 'Hyper+2')).toBe('keys.notAChord')
})
