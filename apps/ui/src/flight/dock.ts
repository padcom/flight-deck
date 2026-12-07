// Flight Data's docking layout: its panels in Mission Planner's arrangement (the HUD at the top left, its tabs under it, the map
// on the right), and the state the commands and the screen share: the layout kept in this window's storage, and, while the
// screen is there, the handle the `view.*` commands act on.
import { injectable } from '../injectable'
import { type DockPanel, type DockPlace, type DockResize, isLayoutOf } from '@flight-deck/design'
import { type ComputedRef, type Ref, type ShallowRef, computed, shallowRef } from 'vue'
import { type SettingReader, type SettingsStorage, persisted } from '../settings'

/** The panels with what Mission Planner has in its tabs, in its order. */
export const TABS = [
  'quick', 'actions', 'messages', 'preflight', 'gauges', 'status', 'servo', 'payload', 'tuning', 'transponder',
] as const

/** The panels of Flight Data. */
export const FLIGHT_PANELS = ['map', 'hud', ...TABS] as const

/** A panel of Flight Data. */
export type FlightPanel = typeof FLIGHT_PANELS[number]

/**
 * Where a panel goes: next to which others.
 *
 * @param id the panel
 * @returns its places, the best first
 */
function placesOf(id: FlightPanel): DockPlace[] {
  if (id === 'map') {
    return [{ panel: 'hud', side: 'right', share: 0.6 }]
  }

  if (id === 'hud') {
    return [...TABS.map(panel => ({ panel, side: 'above' as const })), { panel: 'map', side: 'left', share: 0.4 }]
  }

  return [
    ...TABS.map(panel => ({ panel, side: 'within' as const })),
    { panel: 'hud', side: 'below' },
    { panel: 'map', side: 'left', share: 0.4 },
  ]
}

/**
 * The panels, in the order they are arranged.
 *
 * @param say a panel's title
 * @returns the panels
 */
export function flightPanels(say: (panel: FlightPanel) => string): DockPanel[] {
  return FLIGHT_PANELS.map(id => ({ id, title: say(id), places: placesOf(id) }))
}

/**
 * The panels that are open in a layout.
 *
 * @param layout the layout, or null for the default arrangement
 * @returns the panels
 */
function openIn(layout: object | null): FlightPanel[] {
  const open = isLayoutOf(layout, FLIGHT_PANELS) ? Object.keys((layout as { panels: object }).panels) : FLIGHT_PANELS

  return FLIGHT_PANELS.filter(panel => open.includes(panel))
}

/** What the commands do to the layout on the screen. */
export interface DockHandle {
  /** The panels in windows of their own. */
  readonly poppedOut: readonly string[]
  /** Shows a panel: in front, and in the layout when it was closed. */
  show(panel: string): void
  /** Closes a panel. */
  close(panel: string): void
  /** Puts a panel in a window of its own; false when it could not. */
  popOut(panel: string): Promise<boolean>
  /** Puts a panel back from its window. */
  dockBack(panel: string): void
  /** Makes a panel larger or smaller. */
  resize(panel: string, change: DockResize): void
  /** Puts every panel back in the default arrangement. */
  reset(): void
}

/** The state of the docking layout. */
export interface DockState {
  /** The layout kept, or null for the default arrangement. */
  readonly layout: Ref<object | null>
  /** The panels that are open. */
  readonly open: ComputedRef<readonly FlightPanel[]>
  /** The layout on the screen, while there is one. */
  readonly handle: ShallowRef<DockHandle | null>
}

/** Where the layout is kept. */
const LAYOUT_KEY = 'flight-deck:flight-layout'

/**
 * Reads a kept layout: an object (DockLayout uses it only when it is of its panels).
 *
 * @param raw the stored value
 * @returns the layout, or undefined when it is not one
 */
const readLayout: SettingReader<object | null> = raw => (typeof raw === 'object' && raw !== null ? raw : undefined)

/**
 * The state of the docking layout.
 *
 * @param storage where the layout is kept
 * @returns the state
 */
export function createDockState(storage: SettingsStorage): DockState {
  const layout = persisted<object | null>(storage, LAYOUT_KEY, null, readLayout)

  return { layout, open: computed(() => openIn(layout.value)), handle: shallowRef(null) }
}

/** The docking state: what makes and provides it, what injects it, and its key. */
export const [provideDock, useDock, DOCK] = injectable('docking state', createDockState)
