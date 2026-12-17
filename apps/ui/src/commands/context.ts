// What the app's commands run in (the registry's context): the vehicle and parameter stores, through which they reach the
// backend, the screen and page shown, the toasts they tell the user with, and the interface's words. Helpers the catalogue's
// areas share: the preconditions and how a request's outcome is told.
import type { Warning } from '../flight/warnings'
import type { AppTiles } from '../map/tiles'
import type { ControlOutcome } from '@flight-deck/contract'
import { type Availability, ENABLED, disabled } from '@flight-deck/commands'
import type { Toasts } from '@flight-deck/design'
import type { Ref } from 'vue'
import type { CalibrationStore } from '../backend/calibration'
import type { FirmwareStore } from '../backend/firmware'
import type { MissionStore } from '../backend/mission'
import type { ParamStore } from '../backend/params'
import type { ToolsStore } from '../backend/tools'
import type { VehicleStore } from '../backend/vehicle'
import type { ParamListState } from '../config/paramList'
import type { FileAccess } from '../files'
import type { ArmingState } from '../flight/arming'
import type { DockState } from '../flight/dock'
import type { PreflightList } from '../flight/preflightList'
import type { OwnCameras } from '../plan/cameras'
import type { MapLayer } from '../map/layers'
import type { PointOfInterest } from '../flight/points'
import type { QuickState } from '../flight/quick'
import type { ActionsLayout } from '../flight/actionsLayout'
import type { Navigation } from '../navigation'
import type { PreferencesState } from '../preferences'
import type { Shortcuts } from '../shortcuts'
import type { AreasState } from '../plan/areas'
import type { PatternsState } from '../plan/patterns'
import type { PlanState } from '../plan/state'
import type { UpdateStore } from '../updates'
import type { WizardState } from '../wizard/state'

/** The context of the app's commands. */
export interface FlightContext extends Navigation {
  /** The maps' tiles. */
  readonly tiles: AppTiles
  /** The vehicle: its link, its state and the requests that act on it. */
  readonly vehicle: VehicleStore
  /** The vehicle's parameters: their values, definitions, drafts and writes. */
  readonly params: ParamStore
  /** The calibrations: the accelerometer's and the compass's on the vehicle, the radio's here. */
  readonly calibration: CalibrationStore
  /** The firmware: what there is, what is chosen, and its writing. */
  readonly firmware: FirmwareStore
  /** The tools with a serial port of their own. */
  readonly tools: ToolsStore
  /** The parameter list's own state (selection, filters; the file under review; its panes). */
  readonly paramList: ParamListState
  /** The files the user saves and opens. */
  readonly files: FileAccess
  /** The vehicle's mission. */
  readonly mission: MissionStore
  /** The mission the Flight Planner edits. */
  readonly plan: PlanState
  /** The fences, rally points and polygon the Flight Planner edits. */
  readonly areas: AreasState
  /** The patterns of that mission. */
  readonly patterns: PatternsState
  /** The Quick view's layout. */
  readonly quick: QuickState
  /** The Actions view's groups of buttons. */
  readonly actions: ActionsLayout
  /** Flight Data's docking layout. */
  readonly dock: DockState
  /** The user's word that the propellers are off, given on the motor test's page. */
  readonly propsOff: Ref<boolean>
  /** The arming helper. */
  readonly arming: ArmingState
  /** The user's own checks before a flight. */
  readonly preflight: PreflightList
  /** Where Flight Data's map was pressed last (for a menu), or null. */
  readonly pressed: Ref<{ lat: number, lon: number } | null>
  /** The times the track on the map was cleared. */
  readonly cleared: Ref<number>
  /** The user's layers over the maps. */
  readonly layers: Ref<MapLayer[]>
  /** The user's own cameras. */
  readonly cameras: Ref<OwnCameras>
  /** The user's points of interest. */
  readonly points: Ref<PointOfInterest[]>
  /** The user's own warnings. */
  readonly warnings: Ref<Warning[]>
  /** The user's settings. */
  readonly preferences: PreferencesState
  /** The keyboard shortcuts. */
  readonly shortcuts: Shortcuts
  /** The setup wizard. */
  readonly wizard: WizardState
  /** The app's updates. */
  readonly updates: UpdateStore
  /** The toasts (the kit's queue). */
  readonly toasts: Pick<Toasts, 'push'>
  /** A message of the interface, with its parameters. */
  say(key: string, params?: Record<string, unknown>): string
}

/** A check of a precondition. */
export type Check = (ctx: FlightContext) => Availability

/**
 * The first precondition that does not hold.
 *
 * @param ctx the context
 * @param checks the preconditions, in the order they are said
 * @returns the first refusal, or ENABLED when all hold
 */
export function allOf(ctx: FlightContext, checks: readonly Check[]): Availability {
  for (const check of checks) {
    const availability = check(ctx)
    if (!availability.enabled) {
      return availability
    }
  }

  return ENABLED
}

/**
 * Whether a vehicle is connected and heard from.
 *
 * @param ctx the context
 * @returns the availability
 */
export const linked: Check = ctx => {
  const heard = ctx.vehicle.link.value.kind === 'connected' && ctx.vehicle.state.value.heartbeat !== null

  return heard ? ENABLED : disabled('vehicle.notConnected')
}

/**
 * Whether the motors are armed.
 *
 * @param ctx the context
 * @returns true when they are
 */
export function isArmed(ctx: FlightContext): boolean {
  return ctx.vehicle.state.value.heartbeat?.armed === true
}

/**
 * Tells the user why a request to the vehicle did not happen (nothing is said when it did: the state shows it).
 *
 * @param ctx the context
 * @param outcome how the request ended
 * @returns the outcome, for the caller of `invoke`
 */
export function report(ctx: FlightContext, outcome: ControlOutcome): ControlOutcome {
  if (!outcome.ok) {
    const text = ctx.say(outcome.reasonKey, outcome.reasonParams)
    ctx.toasts.push({ id: `refused-${outcome.reasonKey}`, severity: 'error', text })
  }

  return outcome
}
