// The hint of an entry's keys, and where a key press types.
import { expect, it } from 'vitest'
import { hintFor, isTypingTarget } from './keys'

const BINDINGS = [
  { id: 'vehicle.mode', args: { mode: 'RTL' }, chord: 'ctrl+alt+r', scope: 'fly' },
  { id: 'vehicle.mode', args: { mode: 'RTL' }, chord: 'Mod+R', scope: 'global' },
  { id: 'go.plan', args: {}, chord: 'F2', scope: 'plan' },
]

it('shows the global keys of an entry in their written form, Mod as the platform has it', () => {
  expect(hintFor(BINDINGS, { id: 'vehicle.mode', args: { mode: 'RTL' } })).toBe('Ctrl+R')
  expect(hintFor(BINDINGS, { id: 'vehicle.mode', args: { mode: 'RTL' } }, true)).toBe('Meta+R')
})

it('shows the keys of a scope when there are no global ones, and nothing for an entry with none', () => {
  expect(hintFor(BINDINGS, { id: 'go.plan', args: {} })).toBe('F2')
  expect(hintFor(BINDINGS, { id: 'vehicle.mode', args: { mode: 'LOITER' } })).toBe('')
  expect(hintFor([{ id: 'x', args: {}, chord: 'Ctrl+', scope: 'global' }], { id: 'x', args: {} })).toBe('')
})

/**
 * An element made from HTML.
 *
 * @param html the element
 * @returns it
 */
function element(html: string): Element {
  const holder = document.createElement('div')
  holder.innerHTML = html

  return holder.firstElementChild!
}

it('takes text fields, text areas and editable content for typing, and not buttons, ticks or the page', () => {
  expect(isTypingTarget(element('<input>'))).toBe(true)
  expect(isTypingTarget(element('<input type="search">'))).toBe(true)
  expect(isTypingTarget(element('<textarea></textarea>'))).toBe(true)
  expect(isTypingTarget(element('<div contenteditable="true"><b>x</b></div>').firstElementChild)).toBe(true)
  expect(isTypingTarget(element('<input type="checkbox">'))).toBe(false)
  expect(isTypingTarget(element('<button></button>'))).toBe(false)
  expect(isTypingTarget(element('<div contenteditable="false"></div>'))).toBe(false)
  expect(isTypingTarget(null)).toBe(false)
})
