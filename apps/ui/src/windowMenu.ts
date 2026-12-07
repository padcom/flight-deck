// The Window menu of the application: the panels of Flight Data, each with a tick while it is open. The menu is the desktop
// shell's: it is told what to show, and tells what was chosen, through what its preload script gives the page (nothing in a
// browser or a test).
import { watch } from 'vue'
import { FLIGHT_PANELS, type FlightPanel } from './flight/dock'

/** The shell's Window menu. */
export interface WindowMenu {
  /** Says what it shows: the panels, and the words that put them all back. */
  show(menu: { panels: { id: string, label: string, open: boolean }[], reset: string }): void
  /** Follows what is chosen: a panel, or '' to put them all back. */
  onChosen(listener: (id: string) => void): void
}

declare global {
  interface Window {
    /** The shell's Window menu. */
    flightDeckMenu?: WindowMenu
  }
}

/**
 * The command a choice in the menu runs.
 *
 * @param id the panel, or '' to put them all back
 * @param open the panels that are open
 * @returns the command and its arguments, or null when there is no such panel
 */
export function chosen(id: string, open: readonly string[]): { command: string, args: Record<string, string> } | null {
  if (id === '') {
    return { command: 'view.reset', args: {} }
  }
  if (!FLIGHT_PANELS.some(panel => panel === id)) {
    return null
  }

  return { command: open.includes(id) ? 'view.close' : 'view.show', args: { panel: id } }
}

/**
 * Keeps the menu as the panels are, and does what is chosen in it.
 *
 * @param menu the menu, when there is one
 * @param open the panels that are open
 * @param say a message
 * @param run runs a command
 */
export function followWindowMenu(
  menu: WindowMenu | undefined,
  open: () => readonly FlightPanel[],
  say: (key: string) => string,
  run: (command: string, args: Record<string, string>) => unknown,
): void {
  if (menu === undefined) {
    return
  }
  watch(open, now => menu.show({
    panels: FLIGHT_PANELS.map(id => ({ id, label: say(`flight.panel.${id}`), open: now.includes(id) })),
    reset: say('cmd.view.reset'),
  }), { immediate: true })
  menu.onChosen(id => {
    const choice = chosen(id, open())
    if (choice !== null) {
      run(choice.command, choice.args)
    }
  })
}
