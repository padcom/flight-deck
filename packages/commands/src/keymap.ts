// Key bindings (docs/ELECTRON-UI.md, "Keyboard shortcuts"). Any command can have one, with fixed arguments or none. Defaults
// come from the commands; the user's changes are stored as overrides of them, so new defaults in an update still arrive.
// A binding is global or belongs to a scope (a screen or pane), and the most specific active scope wins. Typing in a text
// field never triggers an unmodified key. Dangerous commands can be bound only to a key with a modifier.
import { type Args, type Command, GLOBAL, type Scope } from './command'
import { entryKey } from './recent'

/** Keys pressed together: modifiers and one key. */
export interface Chord {
  /** Control (on macOS too: `Mod` is the platform's command key). */
  ctrl: boolean
  /** Alt (Option). */
  alt: boolean
  /** Shift. */
  shift: boolean
  /** Meta (Command, Windows key). */
  meta: boolean
  /** The key, as `KeyboardEvent.key` names it, letters upper case (`K`, `F5`, `Enter`, `ArrowUp`, `,`). */
  key: string
}

/** What a key press is, as a `KeyboardEvent` has it. */
export interface KeyPress {
  /** The key. */
  key: string
  /** Whether Control is down. */
  ctrlKey: boolean
  /** Whether Alt is down. */
  altKey: boolean
  /** Whether Shift is down. */
  shiftKey: boolean
  /** Whether Meta is down. */
  metaKey: boolean
}

/** A binding: keys that run a command with fixed arguments, in a scope. */
export interface Binding {
  /** The command. */
  id: string
  /** Its arguments. */
  args: Args
  /** The keys, in their written form (`Ctrl+Shift+P`). */
  chord: string
  /** Where it applies. */
  scope: Scope
}

/** The user's changes: by binding slot (`bindingSlot`), the keys it has now, or null when removed. */
export type KeyOverrides = Readonly<Record<string, string | null>>

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const
const MODIFIER_NAMES: string[] = MODIFIERS.map(m => m.toLowerCase())
const NAMED = new Map([['space', ' '], ['plus', '+'], ['esc', 'Escape'], ['del', 'Delete'], ['return', 'Enter']])

/**
 * A key's name in a chord: one letter upper case, a named key as `KeyboardEvent.key` has it.
 *
 * @param key the key
 * @returns its name
 */
function keyName(key: string): string {
  const named = NAMED.get(key.toLowerCase()) ?? key

  return named.length === 1 ? named.toUpperCase() : named[0]!.toUpperCase() + named.slice(1)
}

/**
 * The name of a written modifier (`Mod` is the platform's command key).
 *
 * @param part the modifier as written
 * @param mac whether the platform is macOS
 * @returns its name, lower case
 */
function modifierOf(part: string, mac: boolean): string {
  const name = part.toLowerCase()
  if (name !== 'mod') {
    return name
  }

  return mac ? 'meta' : 'ctrl'
}

/**
 * A chord of these modifiers and key.
 *
 * @param mods the modifiers' names
 * @param key the key
 * @returns the chord
 */
function chordFrom(mods: Set<string>, key: string): Chord {
  return { ctrl: mods.has('ctrl'), alt: mods.has('alt'), shift: mods.has('shift'), meta: mods.has('meta'), key: keyName(key) }
}

/**
 * Reads a chord written as `Ctrl+Shift+P` (`Mod` is Meta on macOS, Ctrl elsewhere; `Plus` is the + key).
 *
 * @param text the chord
 * @param mac whether the platform is macOS
 * @returns the chord, or null when it isn't one
 */
export function parseChord(text: string, mac = false): Chord | null {
  const parts = text.split('+').map(part => part.trim())
  const key = parts.pop()!
  const mods = new Set(parts.map(part => modifierOf(part, mac)))
  const valid = key !== '' && [...mods].every(mod => MODIFIER_NAMES.includes(mod))

  return valid ? chordFrom(mods, key) : null
}

/**
 * A chord in its written form, modifiers in a fixed order.
 *
 * @param chord the chord
 * @returns `Ctrl+Shift+P`
 */
export function formatChord(chord: Chord): string {
  const on = [chord.ctrl, chord.alt, chord.shift, chord.meta]
  const key = chord.key === '+' ? 'Plus' : chord.key

  return [...MODIFIERS.filter((_, i) => on[i]), key === ' ' ? 'Space' : key].join('+')
}

/**
 * A chord's written form in the one order, or the text as it is when it isn't a chord.
 *
 * @param text the chord
 * @param mac whether the platform is macOS
 * @returns the normal form
 */
function normalized(text: string, mac: boolean): string {
  const chord = parseChord(text, mac)

  return chord === null ? text : formatChord(chord)
}

/**
 * The chord of a key press.
 *
 * @param press the press
 * @returns the chord
 */
export function chordOf(press: KeyPress): Chord {
  return { ctrl: press.ctrlKey, alt: press.altKey, shift: press.shiftKey, meta: press.metaKey, key: keyName(press.key) }
}

/**
 * Whether a chord has a modifier that doesn't type (Ctrl, Alt or Meta).
 *
 * @param chord the chord
 * @returns true when it has
 */
export function hasModifier(chord: Chord): boolean {
  return chord.ctrl || chord.alt || chord.meta
}

/**
 * Whether a chord may fire while the focus is in a text field: one with a modifier, or a function key.
 *
 * @param chord the chord
 * @returns true when it may
 */
export function firesWhileTyping(chord: Chord): boolean {
  return hasModifier(chord) || /^F\d{1,2}$/u.test(chord.key)
}

/**
 * The slot of a binding: which command, with which arguments, in which scope (what an override replaces).
 *
 * @param binding the binding (its keys don't matter)
 * @returns the slot
 */
export function bindingSlot(binding: Omit<Binding, 'chord'>): string {
  return `${entryKey(binding)} @${binding.scope}`
}

/**
 * The default bindings of the commands.
 *
 * @param commands the commands
 * @returns the bindings
 */
export function defaultBindings(commands: readonly Command<unknown>[]): Binding[] {
  return commands.flatMap(command => (command.keys ?? []).map(k => ({
    id: command.id, args: k.args ?? {}, chord: k.chord, scope: k.scope ?? GLOBAL,
  })))
}

/**
 * The bindings in effect: the defaults with the user's overrides applied (changed keys, removed ones, added ones).
 *
 * @param defaults the default bindings
 * @param overrides the user's changes
 * @param slots the bindings the overrides name, by slot (for the ones the user added: their command, args and scope)
 * @returns the bindings
 */
export function effectiveBindings(
  defaults: readonly Binding[],
  overrides: KeyOverrides,
  slots: ReadonlyMap<string, Omit<Binding, 'chord'>>,
): Binding[] {
  const bySlot = new Map(defaults.map(b => [bindingSlot(b), b]))
  const changed = Object.entries(overrides).flatMap(([slot, chord]): [string, Binding][] => {
    const base = bySlot.get(slot) ?? slots.get(slot)

    return base === undefined ? [] : [[slot, { ...base, chord: chord ?? '' }]]
  })

  return [...new Map([...bySlot, ...changed]).values()].filter(b => b.chord !== '')
}

/** Two or more bindings with the same keys in the same scope. */
export interface Conflict {
  /** The keys. */
  chord: string
  /** The scope. */
  scope: Scope
  /** The bindings that share them. */
  bindings: Binding[]
}

/**
 * The bindings that share keys in a scope.
 *
 * @param bindings the bindings
 * @param mac whether the platform is macOS
 * @returns the conflicts
 */
export function conflicts(bindings: readonly Binding[], mac = false): Conflict[] {
  const groups = new Map<string, Binding[]>()
  for (const b of bindings) {
    const key = `${normalized(b.chord, mac)} @${b.scope}`
    groups.set(key, [...groups.get(key) ?? [], b])
  }

  return [...groups.values()].filter(group => group.length > 1).map(group => ({
    chord: group[0]!.chord, scope: group[0]!.scope, bindings: group,
  }))
}

/**
 * What is wrong with binding a command to keys, or null: keys that aren't a chord, or a dangerous command on keys with no
 * modifier.
 *
 * @param command the command
 * @param chord the keys
 * @returns the message key of the problem, or null
 */
export function bindingProblem(command: Command<unknown>, chord: string): string | null {
  const parsed = parseChord(chord)
  if (parsed === null) {
    return 'keys.notAChord'
  }

  return command.dangerous === true && !hasModifier(parsed) ? 'keys.dangerousNeedsModifier' : null
}

/** Where a key press happens. */
export interface PressContext {
  /** The active scopes, the most specific first (the global scope is always last, whether listed or not). */
  scopes: readonly Scope[]
  /** Whether the focus is in a text field. */
  typing: boolean
  /** Whether the platform is macOS. */
  mac?: boolean
}

/**
 * The binding a key press runs: the one with its keys in the most specific active scope.
 *
 * @param bindings the bindings in effect
 * @param press the key press
 * @param where where it happens
 * @returns the binding, or null
 */
export function bindingFor(bindings: readonly Binding[], press: KeyPress, where: PressContext): Binding | null {
  const pressed = chordOf(press)
  if (where.typing && !firesWhileTyping(pressed)) {
    return null
  }
  const written = formatChord(pressed)
  const matching = bindings.filter(b => normalized(b.chord, where.mac === true) === written)
  const scopes = [...where.scopes.filter(scope => scope !== GLOBAL), GLOBAL]
  const scope = scopes.find(s => matching.some(b => b.scope === s))

  return matching.find(b => b.scope === scope) ?? null
}
