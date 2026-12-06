// The user's keyboard shortcuts (R28 to R32): the commands' default keys with the user's changes over them, kept in this window's
// storage as the changes alone, so new defaults of an update still arrive.
import {
  type Args, type Binding, type Command, type KeyOverrides, bindingProblem, bindingSlot, defaultBindings, effectiveBindings,
  formatChord, parseChord,
} from '@flight-deck/commands'
import { type ComputedRef, type InjectionKey, type Ref, computed, inject, ref } from 'vue'
import { type SettingsStorage, persisted } from './settings'

/** What a shortcut is for: a command with its arguments, in a scope. */
export type Slot = Omit<Binding, 'chord'>

/** A change of the user's: the keys a slot has now (null: none). */
export interface KeyChange extends Slot {
  /** The keys. */
  chord: string | null
}

/** The shortcuts. */
export interface Shortcuts {
  /** The shortcuts in effect. */
  readonly bindings: ComputedRef<readonly Binding[]>
  /** The user's changes. */
  readonly changes: Ref<KeyChange[]>
  /** The slot whose new keys are waited for (no shortcut runs meanwhile). */
  readonly capturing: Ref<Slot | null>
  /** Gives the commands, once they are registered. */
  use(commands: readonly Command<unknown>[]): void
  /** The shortcut that has some keys in a scope, if one has. */
  holder(chord: string, scope: string): Binding | undefined
  /** Gives a slot its keys (null: none). */
  set(slot: Slot, chord: string | null): void
  /** Takes other changes in place of the user's. */
  replace(changes: KeyChange[]): void
  /** Puts a slot's default keys back; every slot's when none is named. */
  reset(slot?: Slot): void
}

/**
 * Whether a stored value is the arguments of a command.
 *
 * @param raw the value
 * @returns true when it is
 */
function isArgs(raw: unknown): raw is Args {
  const plain = typeof raw === 'object' && raw !== null && !Array.isArray(raw)

  return plain && Object.values(raw).every(value => ['string', 'number', 'boolean'].includes(typeof value))
}

/**
 * Whether a stored value is keys, or none.
 *
 * @param raw the value
 * @returns true when it is
 */
function isKeys(raw: unknown): raw is string | null {
  return raw === null || (typeof raw === 'string' && parseChord(raw) !== null)
}

/**
 * Whether a stored value is a change.
 *
 * @param raw the value
 * @returns true when it is
 */
function isChange(raw: unknown): raw is KeyChange {
  const { id, args, scope, chord } = { ...raw as Partial<KeyChange> | null }

  return [id, scope].every(text => typeof text === 'string') && isArgs(args) && isKeys(chord)
}

/**
 * Reads changes: those kept, or a file's.
 *
 * @param raw the value
 * @returns the changes, or undefined when it is not a list of them
 */
export function readChanges(raw: unknown): KeyChange[] | undefined {
  return Array.isArray(raw) && raw.every(isChange) ? raw : undefined
}

/**
 * The changes a command may have: a dangerous command's keys have a modifier.
 *
 * @param changes the changes
 * @param commands the commands
 * @returns those that may be
 */
function allowed(changes: readonly KeyChange[], commands: readonly Command<unknown>[]): KeyChange[] {
  const byId = new Map(commands.map(command => [command.id, command]))

  return changes.filter(({ id, chord }) => {
    const command = byId.get(id)

    return chord === null || (command !== undefined && bindingProblem(command, chord) === null)
  })
}

/**
 * Keys as they are written, always the same way.
 *
 * @param chord the keys
 * @param mac whether the platform is macOS
 * @returns the keys
 */
function writtenChord(chord: string, mac: boolean): string {
  const parsed = parseChord(chord, mac)

  return parsed === null ? chord : formatChord(parsed)
}

/**
 * The shortcuts.
 *
 * @param storage where the changes are kept
 * @param mac whether the platform is macOS
 * @returns the shortcuts
 */
export function createShortcuts(storage: SettingsStorage, mac: boolean): Shortcuts {
  const commands = ref<readonly Command<unknown>[]>([])
  const changes = persisted<KeyChange[]>(storage, 'flight-deck:keys', [], readChanges)
  const bindings = computed(() => {
    const usable = allowed(changes.value, commands.value)
    const overrides: KeyOverrides = Object.fromEntries(usable.map(change => [bindingSlot(change), change.chord]))

    return effectiveBindings(defaultBindings(commands.value), overrides, new Map(usable.map(c => [bindingSlot(c), c])))
  })
  const without = (slot: Slot): KeyChange[] => changes.value.filter(change => bindingSlot(change) !== bindingSlot(slot))
  const written = (chord: string): string => writtenChord(chord, mac)

  return {
    bindings, changes, capturing: ref(null),
    use: list => {
      commands.value = list
    },
    holder: (chord, scope) => bindings.value.find(b => b.scope === scope && written(b.chord) === written(chord)),
    set: ({ id, args, scope }, chord) => {
      changes.value = [...without({ id, args, scope }), { id, args, scope, chord }]
    },
    replace: list => {
      changes.value = list
    },
    reset: slot => {
      changes.value = slot === undefined ? [] : without(slot)
    },
  }
}

/** Where the shortcuts are provided. */
export const SHORTCUTS: InjectionKey<Shortcuts> = Symbol('shortcuts')

/**
 * The shortcuts the app provided.
 *
 * @returns the shortcuts
 */
export function useShortcuts(): Shortcuts {
  const shortcuts = inject(SHORTCUTS)
  if (shortcuts === undefined) {
    throw new Error('no shortcuts were provided')
  }

  return shortcuts
}
