// The two pieces of state a host usually keeps for the kit's command parts, ready made: the recently used entries (Drone
// Configurator's useCommandUsage, with arguments) and the palette's open flag (its useCommandPalette). An app may keep either
// its own way; these only need a place to store the recent list's text.
import { type Ref, ref, shallowRef } from 'vue'
import { type RecentEntry, parseRecent, serializeRecent, withUsed } from '@flight-deck/commands'
import type { PaletteState, RecentList } from './host'

/**
 * A recent list kept in memory and written out on every use.
 *
 * @param stored the text the settings hold, if any (a missing or damaged one is an empty list)
 * @param save stores the list's text (in the user's settings); nothing is stored when omitted
 * @returns the list
 */
export function createRecentList(stored?: string, save?: (text: string) => void): RecentList {
  const entries = shallowRef<readonly RecentEntry[]>(parseRecent(stored))

  return {
    entries: () => entries.value,
    used: entry => {
      entries.value = withUsed(entries.value, entry)
      save?.(serializeRecent(entries.value))
    },
  }
}

/** The palette's open state with the ways to change it. */
export interface PaletteToggle extends PaletteState {
  /** True while the palette is shown. */
  readonly open: Ref<boolean>
  /** Shows it. */
  show(): void
  /** Shows it if it is closed, closes it if it is open. */
  toggle(): void
}

/**
 * The palette's open state.
 *
 * @returns the flag and how to change it
 */
export function createPaletteState(): PaletteToggle {
  const open = ref(false)

  return {
    open,
    show: () => {
      open.value = true
    },
    hide: () => {
      open.value = false
    },
    toggle: () => {
      open.value = !open.value
    },
  }
}

/**
 * Whether a modal dialog is open (a confirmation, a form): the palette does not open over one.
 *
 * @returns true when one is
 */
export function otherDialogOpen(): boolean {
  return document.querySelector('dialog[open]') !== null
}

/**
 * Closes the palette if it is open; opens it unless another dialog is open. What the command that shows the palette does.
 *
 * @param palette the palette's state
 */
export function toggleUnlessCovered(palette: PaletteToggle): void {
  if (palette.open.value) {
    palette.hide()
  } else if (!otherDialogOpen()) {
    palette.show()
  }
}
