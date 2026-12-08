// The application's menu: Electron's, and in Window the panels of Flight Data, each with a tick while it is open.
import type { MenuItemConstructorOptions } from 'electron'

/** What the Window menu shows. */
export interface WindowMenu {
  /** The panels. */
  panels: { id: string, label: string, open: boolean }[]
  /** The words that put them all back where they were at first. */
  reset: string
  /** The words of the rest of the menu, by Electron's names for what it has. */
  words: Record<string, string>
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
 * Whether what the page sent is texts.
 *
 * @param raw what it sent
 * @returns true when it is
 */
function areTexts(raw: unknown): boolean {
  return typeof raw === 'object' && Object.values(Object(raw) as object).every(text => typeof text === 'string')
}

/**
 * Reads what the page says the Window menu shows.
 *
 * @param raw what it sent
 * @returns the menu, or null when it is not one
 */
export function readMenu(raw: unknown): WindowMenu | null {
  const { panels, reset, words } = Object(raw) as Record<string, unknown>
  const right = [Array.isArray(panels) && panels.every(isPanel), areTexts([reset]), areTexts(words)]

  return right.every(Boolean) ? raw as WindowMenu : null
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

/** A line between the items of a menu. */
const LINE = '-'

/** What Electron's menus have. */
const APP = ['about', LINE, 'services', LINE, 'hide', 'hideOthers', 'unhide', LINE, 'quit']
const EDIT = ['undo', 'redo', LINE, 'cut', 'copy', 'paste', 'selectAll']
const VIEW = ['reload', 'forceReload', 'toggleDevTools', LINE, 'resetZoom', 'zoomIn', 'zoomOut', LINE, 'togglefullscreen']

/**
 * Something of Electron's, in the user's language once the page said its words, and in English until then.
 *
 * @param words the words
 * @param role Electron's name for it
 * @returns it
 */
function named(words: Record<string, string>, role: string): MenuItemConstructorOptions {
  const label = words[role]

  return { role: role as 'copy', ...label === undefined ? {} : { label } }
}

/**
 * What Electron has in a menu.
 *
 * @param words the words
 * @param roles Electron's names
 * @returns the items
 */
function itemsOf(words: Record<string, string>, roles: readonly string[]): MenuItemConstructorOptions[] {
  return roles.map(role => (role === LINE ? { type: 'separator' } : named(words, role)))
}

/**
 * The Window menu.
 *
 * @param last what Electron has last in it
 * @param menu what it shows, or null until the page said
 * @param choose hears which panel was chosen
 * @returns the menu
 */
function windowMenu(last: string, menu: WindowMenu | null, choose: (id: string) => void): MenuItemConstructorOptions {
  const own = menu === null ? [] : [...panelItems(menu, choose), { type: 'separator' as const }]
  const { words } = { words: {} as Record<string, string>, ...menu }

  return { role: 'window', label: words.windowMenu ?? 'Window', submenu: [...own, ...itemsOf(words, ['minimize', 'zoom', last])] }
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
  const { words } = { words: {}, ...menu }
  const [file, last] = mac ? ['close', 'front'] as const : ['quit', 'close'] as const

  return [
    ...mac ? [{ ...named(words, 'appMenu'), submenu: itemsOf(words, APP) }] : [],
    { ...named(words, 'fileMenu'), submenu: itemsOf(words, [file]) },
    { ...named(words, 'editMenu'), submenu: itemsOf(words, EDIT) },
    { ...named(words, 'viewMenu'), submenu: itemsOf(words, VIEW) },
    windowMenu(last, menu, choose),
  ]
}
