// Flight Data's docking layout: its panels in Mission Planner's arrangement (the HUD at the top left, the tabs under it, the map
// on the right), and the state the commands and the screen share: the layout kept in this window's storage, and, while the
// screen is there, the handle the `view.*` commands act on.
import type { DockPanel, DockResize } from '@flight-deck/design'
import { type InjectionKey, type Ref, type ShallowRef, inject, shallowRef } from 'vue'
import { type SettingReader, type SettingsStorage, persisted } from '../settings'

/** The panels of Flight Data. */
export const FLIGHT_PANELS = ['map', 'hud', 'tabs'] as const

/** A panel of Flight Data. */
export type FlightPanel = typeof FLIGHT_PANELS[number]

/** Where each panel goes by default. */
const PLACES: Readonly<Record<FlightPanel, DockPanel['beside']>> = {
  map: undefined,
  hud: { panel: 'map', side: 'left', share: 0.4 },
  tabs: { panel: 'hud', side: 'below', share: 0.5 },
}

/**
 * The panels, in the order they are arranged.
 *
 * @param say a panel's title
 * @returns the panels
 */
export function flightPanels(say: (panel: FlightPanel) => string): DockPanel[] {
  return FLIGHT_PANELS.map(id => ({ id, title: say(id), ...(PLACES[id] && { beside: PLACES[id] }) }))
}

/** What the commands do to the layout on the screen. */
export interface DockHandle {
  /** The panels in windows of their own. */
  readonly poppedOut: readonly string[]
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
  return { layout: persisted<object | null>(storage, LAYOUT_KEY, null, readLayout), handle: shallowRef(null) }
}

/** Where the state is provided. */
export const DOCK: InjectionKey<DockState> = Symbol('dock')

/**
 * The docking state the app provided.
 *
 * @returns the state
 */
export function useDock(): DockState {
  const state = inject(DOCK)
  if (state === undefined) {
    throw new Error('No docking state was provided')
  }

  return state
}
