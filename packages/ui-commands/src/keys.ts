// What the kit's command parts need of the keymap besides `bindingFor`: the hint of an entry's keys, and whether a key press
// happens where the user types.
import { type Binding, GLOBAL, type RecentEntry, entryKey, formatChord, parseChord } from '@flight-deck/commands'

/**
 * The keys of an entry, as written: its global binding, else the first in a scope.
 *
 * @param bindings the bindings in effect
 * @param entry the command and its arguments
 * @returns the keys, or an empty string when it has none
 */
function keysOf(bindings: readonly Binding[], entry: RecentEntry): string {
  const key = entryKey(entry)
  const own = bindings.filter(binding => entryKey(binding) === key)

  return (own.find(b => b.scope === GLOBAL) ?? own[0])?.chord ?? ''
}

/**
 * The keys of an entry as they are shown (`Ctrl+Shift+P`; on macOS `Mod` is shown as `Meta`): its global binding, else the
 * first in a scope.
 *
 * @param bindings the bindings in effect
 * @param entry the command and its arguments
 * @param mac whether the platform is macOS
 * @returns the hint, or an empty string when it has no keys
 */
export function hintFor(bindings: readonly Binding[], entry: RecentEntry, mac = false): string {
  const chord = parseChord(keysOf(bindings, entry), mac)

  return chord === null ? '' : formatChord(chord)
}

/** The kinds of input that take no text: a key pressed on one is not typing. */
const UNTYPED = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'])

/** What takes text besides an input. */
const TYPED = 'textarea, [contenteditable]:not([contenteditable="false"])'

/**
 * Whether an element is one the user types in: a text field, a text area, or editable content.
 *
 * @param target where the key press happened
 * @returns true when it is
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) {
    return !UNTYPED.has(target.type)
  }

  return target instanceof HTMLElement && target.closest(TYPED) !== null
}
