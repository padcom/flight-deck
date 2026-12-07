// The application's menu: Electron's, and in Window the panels of Flight Data, each with a tick while it is open.
import type { MenuItemConstructorOptions } from 'electron'

/** What the Window menu shows. */
export interface WindowMenu {
  /** The panels. */
  panels: { id: string, label: string, open: boolean }[]
  /** The words that put them all back where they were at first. */
  reset: string
}

/**
 * Whether what the page sent is a panel of the menu.
 *
 * @param raw what it sent
 * @returns true when it is
 */
function isPanel(raw: unknown): boolean {
  const { id, label, open } = Object(raw) as Record<string, unknown>

  return typeof id === 'string' && typeof label === 'string' && typeof open === 'boolean'
}

/**
 * Reads what the page says the Window menu shows.
 *
 * @param raw what it sent
 * @returns the menu, or null when it is not one
 */
export function readMenu(raw: unknown): WindowMenu | null {
  const { panels, reset } = Object(raw) as Record<string, unknown>

  return Array.isArray(panels) && panels.every(isPanel) && typeof reset === 'string' ? raw as WindowMenu : null
}

/**
 * The panels in the Window menu.
 *
 * @param menu what it shows
 * @param choose hears which was chosen ('': put them all back)
 * @returns the items
 */
function panelItems(menu: WindowMenu, choose: (id: string) => void): MenuItemConstructorOptions[] {
  return [
    ...menu.panels.map(({ id, label, open }): MenuItemConstructorOptions => ({
      id: `panel-${id}`, label, type: 'checkbox', checked: open,
      // The tick is the page's to change, once the panel is open or closed.
      click: item => {
        item.checked = open
        choose(id)
      },
    })),
    { type: 'separator' },
    { id: 'panel-reset', label: menu.reset, click: () => choose('') },
  ]
}

/**
 * The application's menu.
 *
 * @param mac whether it is macOS's
 * @param menu what the Window menu shows, or null until the page said
 * @param choose hears which panel was chosen ('': put them all back)
 * @returns the menu
 */
export function appMenu(mac: boolean, menu: WindowMenu | null, choose: (id: string) => void): MenuItemConstructorOptions[] {
  return [
    ...mac ? [{ role: 'appMenu' as const }] : [],
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      role: 'window', label: 'Window', submenu: [
        ...menu === null ? [] : [...panelItems(menu, choose), { type: 'separator' as const }],
        { role: 'minimize' },
        { role: 'zoom' },
        { role: mac ? 'front' : 'close' },
      ],
    },
  ]
}
