// The Window menu of the application: the panels of Flight Data, each with a tick while it is open. The menu is the desktop
// shell's: it is told what to show, and tells what was chosen, through what its preload script gives the page (nothing in a
// browser or a test).
import { watch } from 'vue'
import { FLIGHT_PANELS, type FlightPanel } from './flight/dock'

/** The shell's Window menu. */
export interface WindowMenu {
  /** Says what it shows: the panels, the words that put them all back, and those of the rest of the menu. */
  show(menu: { panels: { id: string, label: string, open: boolean }[], reset: string, words: Record<string, string> }): void
  /** Follows what is chosen: a panel, or '' to put them all back. */
  onChosen(listener: (id: string) => void): void
}

/** What is in the rest of the menu, by Electron's names. */
const ROLES = [
  'fileMenu',
  'editMenu',
  'viewMenu',
  'windowMenu',
  'about',
  'services',
  'hide',
  'hideOthers',
  'unhide',
  'quit',
  'close',
  'undo',
  'redo',
  'cut',
  'copy',
  'paste',
  'selectAll',
  'reload',
  'forceReload',
  'toggleDevTools',
  'resetZoom',
  'zoomIn',
  'zoomOut',
  'togglefullscreen',
  'minimize',
  'zoom',
  'front',
]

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
  watch(() => ({
    panels: FLIGHT_PANELS.map(id => ({ id, label: say(`flight.panel.${id}`), open: open().includes(id) })),
    reset: say('cmd.view.reset'),
    words: Object.fromEntries(ROLES.map(role => [role, say(`menu.${role}`)])),
  }), shown => menu.show(shown), { immediate: true })
  menu.onChosen(id => {
    const choice = chosen(id, open())
    if (choice !== null) {
      run(choice.command, choice.args)
    }
  })
}
