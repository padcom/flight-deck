// The panes of the Full Parameter List as the commands reach them (paramList.ts's PaneHandle): the groups, the search, the
// list and the selected parameter, each given the focus by what its component exposes (the groups by their button that is the
// tab stop), and the pane the focus is in found by where it is in the page.
import { PANES, type Pane, type PaneHandle } from './paramList'

/** What the page gives: its root, and the components that take the focus. */
export interface PaneParts {
  /** The page's root. */
  root(): HTMLElement | null
  /** The search. */
  filter(): { focus(): void } | null
  /** The list. */
  table(): { focus(): void } | null
  /** The selected parameter. */
  editor(): { focus(): void | Promise<void> } | null
}

/** The element of each pane in the page. */
const SELECTORS: Readonly<Record<Pane, string>> = {
  groups: '.param-groups',
  search: '.param-search',
  list: '.param-scroll',
  editor: '.detail',
}

/** The value field of the selected parameter. */
const VALUE_FIELD = '.param-edit input'

/**
 * The element that has the focus, if it is in the page.
 *
 * @param root the page's root
 * @returns the element, or null
 */
function focusedIn(root: HTMLElement | null): HTMLElement | null {
  if (root === null) {
    return null
  }
  const active = root.ownerDocument.activeElement

  return active instanceof HTMLElement && root.contains(active) ? active : null
}

/**
 * Gives the groups the focus: the group that is the tab stop.
 *
 * @param root the page's root
 */
function focusGroups(root: HTMLElement | null): void {
  root?.querySelector<HTMLElement>('.param-groups button[tabindex="0"], .param-groups button')?.focus()
}

/**
 * The panes of a page.
 *
 * @param parts what the page gives
 * @returns the handle
 */
export function panesOf(parts: PaneParts): PaneHandle {
  const focusers: Record<Pane, () => void> = {
    groups: () => focusGroups(parts.root()),
    search: () => parts.filter()?.focus(),
    list: () => parts.table()?.focus(),
    editor: () => void parts.editor()?.focus(),
  }

  return {
    focus: pane => focusers[pane](),
    current: () => {
      const active = focusedIn(parts.root())

      return active === null ? null : PANES.find(pane => active.closest(SELECTORS[pane]) !== null) ?? null
    },
    typing: () => focusedIn(parts.root())?.matches(VALUE_FIELD) === true,
    settle: () => {
      const field = focusedIn(parts.root())
      if (field?.matches(VALUE_FIELD) === true) {
        field.blur()
        field.focus()
      }
    },
  }
}
