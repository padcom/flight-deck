// Flight Data's docking layout: its panels (by default the HUD at the top left, the Quick view under it, the map on the right,
// each with others behind it), and the state the commands and the screen share: the layout kept in this window's storage, and,
// while the screen is there, the handle the `view.*` commands act on.
import { injectable } from '../injectable'
import { type DockPanel, type DockPlace, type DockResize, isLayoutOf } from '@flight-deck/design'
import { type ComputedRef, type Ref, type ShallowRef, computed, shallowRef } from 'vue'
import { type SettingReader, type SettingsStorage, persisted } from '../settings'

/** The panels with what Mission Planner has in its tabs, in its order. */
export const TABS = [
  'quick', 'actions', 'messages', 'preflight', 'gauges', 'status', 'servo', 'payload', 'tuning', 'transponder', 'arming',
] as const

/** The panels of Flight Data. */
export const FLIGHT_PANELS = ['map', 'hud', ...TABS] as const

/** A panel of Flight Data. */
export type FlightPanel = typeof FLIGHT_PANELS[number]

/** The panels that are open by default, in the order they are arranged; the first of those in a place is in front. */
export const OPEN_PANELS: readonly FlightPanel[] = ['map', 'hud', 'preflight', 'quick', 'messages', 'actions', 'status']

/** The panels at the top left. */
const TOP: readonly FlightPanel[] = ['hud', 'preflight']

/** The panels on the right. */
const RIGHT: readonly FlightPanel[] = ['map', 'status']

/** The panels at the bottom left: the rest. */
const BOTTOM: readonly FlightPanel[] = TABS.filter(panel => ![...TOP, ...RIGHT].includes(panel))

/**
 * The places next to some panels.
 *
 * @param panels the panels
 * @param side the side of them
 * @param share how much of the layout it takes
 * @returns the places
 */
function nextTo(panels: readonly FlightPanel[], side: DockPlace['side'], share?: number): DockPlace[] {
  return panels.map(panel => ({ panel, side, ...(share === undefined ? {} : { share }) }))
}

/**
 * Where a panel goes: next to which others.
 *
 * @param id the panel
 * @returns its places, the best first
 */
function placesOf(id: FlightPanel): DockPlace[] {
  if (RIGHT.includes(id)) {
    return [...nextTo(RIGHT, 'within'), ...nextTo([...TOP, ...BOTTOM], 'right', 0.6)]
  }

  const [own, other, side] = TOP.includes(id) ? [TOP, BOTTOM, 'above'] as const : [BOTTOM, TOP, 'below'] as const

  return [...nextTo(own, 'within'), ...nextTo(other, side), ...nextTo(RIGHT, 'left', 0.4)]
}

/**
 * The panels, in the order they are arranged.
 *
 * @param say a panel's title
 * @returns the panels
 */
export function flightPanels(say: (panel: FlightPanel) => string): DockPanel[] {
  const closed = FLIGHT_PANELS.filter(panel => !OPEN_PANELS.includes(panel))

  return [...OPEN_PANELS, ...closed].map(id => ({ id, title: say(id), places: placesOf(id), closed: closed.includes(id) }))
}

/**
 * The panels that are open in a layout.
 *
 * @param layout the layout, or null for the default arrangement
 * @returns the panels
 */
function openIn(layout: object | null): FlightPanel[] {
  const open = isLayoutOf(layout, FLIGHT_PANELS) ? Object.keys((layout as { panels: object }).panels) : OPEN_PANELS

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
