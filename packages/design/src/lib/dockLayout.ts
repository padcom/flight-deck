// What a dock layout is made of, apart from dockview: the panels with their default arrangement, the reading of a kept
// layout (one that has other panels is not used), and how a panel grows. Pure.

/** A panel of a dock layout. */
export interface DockPanel {
  /** Its name, and its slot's. */
  id: string
  /** Its title, on its tab. */
  title: string
  /**
   * Where it goes: the first of these whose other panel is in the layout (none: at the layout's right side). In the default
   * arrangement the panels are put in their order, each next to one before it; the first fills the layout.
   */
  places: readonly DockPlace[]
  /** Whether it is closed in the default arrangement. */
  closed?: boolean
}

/** A place in a dock layout, next to another panel. */
export interface DockPlace {
  /** The other panel. */
  panel: string
  /** The side of it this one goes to; `within`: to its tabs. */
  side: 'left' | 'right' | 'above' | 'below' | 'within'
  /** How much of the layout's width (left, right) or height (above, below) it takes: 0 to 1. */
  share?: number
}

/** The sides that are across. */
const ACROSS = ['left', 'right']

/** A panel's share of the layout, when its place says none. */
const HALF = 0.5

/**
 * The size a panel begins with.
 *
 * @param place its place
 * @param size the layout's size
 * @param size.width its width (px)
 * @param size.height its height (px)
 * @returns its width, its height, or neither
 */
export function beginning(
  place: DockPlace, size: { width: number, height: number },
): { initialWidth?: number, initialHeight?: number } {
  const { side, share = HALF } = place
  if (side === 'within') {
    return {}
  }

  return ACROSS.includes(side) ? { initialWidth: size.width * share } : { initialHeight: size.height * share }
}

/** The ways a panel's size changes. */
export const DOCK_RESIZES = ['wider', 'narrower', 'taller', 'shorter'] as const

/** A way a panel's size changes. */
export type DockResize = typeof DOCK_RESIZES[number]

/** How much a panel's size changes at a time (px). */
export const DOCK_STEP = 48

/** What each change does: by how many steps across and down. */
const STEPS: Readonly<Record<DockResize, { width: number } | { height: number }>> = {
  wider: { width: 1 },
  narrower: { width: -1 },
  taller: { height: 1 },
  shorter: { height: -1 },
}

/**
 * A panel's size after a change.
 *
 * @param size its size
 * @param size.width its width (px)
 * @param size.height its height (px)
 * @param change the change
 * @returns the side that changes, with its new length
 */
export function resized(size: { width: number, height: number }, change: DockResize): { width?: number, height?: number } {
  const step = STEPS[change]

  return 'width' in step ? { width: size.width + step.width * DOCK_STEP } : { height: size.height + step.height * DOCK_STEP }
}

/**
 * Whether a kept value is a layout of these panels, some of which may be closed (a layout of another version of the app may
 * have others).
 *
 * @param raw the kept value
 * @param ids the panels
 * @returns true when it is
 */
export function isLayoutOf(raw: unknown, ids: readonly string[]): boolean {
  const panels = (raw as { panels?: unknown } | null | undefined)?.panels
  if (typeof panels !== 'object' || panels === null) {
    return false
  }

  return Object.keys(panels).every(id => ids.includes(id))
}
