// What a dock layout is made of, apart from dockview: the panels with their default arrangement, the reading of a kept
// layout (one that does not have just these panels is not used), and how a panel grows. Pure.

/** A panel of a dock layout. */
export interface DockPanel {
  /** Its name, and its slot's. */
  id: string
  /** Its title, on its tab. */
  title: string
  /** Where it goes in the default arrangement, next to a panel before it (the first panel fills the layout). */
  beside?: {
    /** The other panel. */
    panel: string
    /** The side of it this one goes to. */
    side: 'left' | 'right' | 'above' | 'below'
    /** How much of the layout's width (left, right) or height (above, below) it takes: 0 to 1. */
    share: number
  }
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
 * Whether a kept value is a layout of just these panels (a layout of another version of the app may have others).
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

  return Object.keys(panels).toSorted().join('\n') === ids.toSorted().join('\n')
}
