// The vehicle's commands: arm and disarm (dangerous: held to confirm), the flight mode (one palette entry and one button per
// common Copter mode), and takeoff (a pair: `vehicle.takeoff` takes the altitude, `vehicle.takeoff.ask` asks for it). Each asks
// the backend through the store and tells the user, in a toast, why the vehicle refused. With several vehicles on the link,
// `vehicle.select` chooses the one the others act on (one palette entry per vehicle heard; the connection bar's selector).
import { type ArgsSchema, type Availability, type Command, ENABLED, type Entry, disabled } from '@flight-deck/commands'
import { modeFamilyOf, modeOptions } from '@flight-deck/contract'
import { showArming } from './arming'
import { takeGuided } from './guided'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/** The group of the vehicle's commands. */
const GROUP = 'cmd.group.vehicle'

/** A flight mode: ArduPilot Copter's custom mode number, its name as the vehicle says it, and the message of its label. */
export interface FlightMode {
  /** The custom mode number. */
  number: number
  /** The vehicle's name of it. */
  name: string
  /** The message of its label. */
  labelKey: string
}

/** The common Copter modes, in the order they are shown. */
export const COPTER_MODES: readonly FlightMode[] = [
  { number: 0, name: 'STABILIZE', labelKey: 'cmd.mode.stabilize' },
  { number: 2, name: 'ALT_HOLD', labelKey: 'cmd.mode.altHold' },
  { number: 5, name: 'LOITER', labelKey: 'cmd.mode.loiter' },
  { number: 4, name: 'GUIDED', labelKey: 'cmd.mode.guided' },
  { number: 3, name: 'AUTO', labelKey: 'cmd.mode.auto' },
  { number: 6, name: 'RTL', labelKey: 'cmd.mode.rtl' },
  { number: 9, name: 'LAND', labelKey: 'cmd.mode.land' },
]

/** The argument of `vehicle.mode`. */
export const MODE_ARGS: ArgsSchema = {
  mode: { type: 'number', labelKey: 'cmd.vehicle.modeArg', integer: true, min: 0, max: 255 },
}

/** A vehicle's MAV_TYPE when none is heard: a quadrotor's. */
const QUADROTOR = 2

/**
 * The modes of the vehicle, the common ones first when it is a Copter.
 *
 * @param ctx the context
 * @returns the modes, each with its number and its words
 */
export function modesOf(ctx: Pick<FlightContext, 'vehicle' | 'say'>): { value: number, label: string }[] {
  const type = ctx.vehicle.state.value.heartbeat?.type ?? QUADROTOR
  const all = modeOptions(type).map(({ value, name }) => ({ value, label: name }))
  if (modeFamilyOf(type) !== 'copter') {
    return all
  }
  const common = COPTER_MODES.map(mode => ({ value: mode.number, label: ctx.say(mode.labelKey) }))

  return [...common, ...all.filter(mode => common.every(one => one.value !== mode.value))]
}

/**
 * Whether the vehicle has a mode.
 *
 * @param ctx the context
 * @param mode its number
 * @returns the availability
 */
function hasMode(ctx: FlightContext, mode: unknown): Availability {
  return modesOf(ctx).some(one => one.value === mode) ? ENABLED : disabled('flight.reason.noMode')
}

/** The argument of `vehicle.takeoff`. */
export const TAKEOFF_ARGS: ArgsSchema = {
  altitude: { type: 'number', labelKey: 'cmd.vehicle.altitude', unit: 'm', min: 1, max: 120 },
}

/** The altitude the takeoff dialog starts from the first time (m). */
export const TAKEOFF_DEFAULT = 10

/** The argument of `vehicle.select`. */
export const SELECT_ARGS: ArgsSchema = {
  system: { type: 'number', labelKey: 'cmd.vehicle.systemArg', integer: true, min: 1, max: 255 },
}

/**
 * A link that has vehicles: connected, or lost (another vehicle may still be heard).
 *
 * @param ctx the context
 * @returns the availability
 */
const hasVehicles: Check = ctx => {
  const { kind } = ctx.vehicle.link.value

  return kind === 'connected' || kind === 'lost' ? ENABLED : disabled('vehicle.notConnected')
}

/**
 * Whether a vehicle was heard on the link.
 *
 * @param ctx the context
 * @param system its system id
 * @returns the availability
 */
function heard(ctx: FlightContext, system: number): Availability {
  const known = ctx.vehicle.vehicles.value.some(v => v.system === system)

  return known ? ENABLED : disabled('flight.reason.unknownVehicle', { system: Number.isFinite(system) ? system : '?' })
}

/**
 * The palette's rows of the select command: one per vehicle heard.
 *
 * @param ctx the context
 * @returns the rows
 */
function selectEntries(ctx: FlightContext): Entry[] {
  return ctx.vehicle.vehicles.value.map(v => ({
    id: 'vehicle.select', args: { system: v.system }, label: ctx.say('cmd.vehicle.selectOf', { system: v.system }),
  }))
}

/**
 * The command that selects the vehicle the others act on.
 *
 * @returns the command
 */
function selectCommand(): Command<FlightContext> {
  return {
    id: 'vehicle.select', labelKey: 'cmd.vehicle.select', groupKey: GROUP, weight: 75, args: SELECT_ARGS, entries: selectEntries,
    isEnabled: (ctx, args) => allOf(ctx, [hasVehicles, () => heard(ctx, Number(args.system))]),
    run: async (ctx, args) => report(ctx, await ctx.vehicle.select(Number(args.system))),
  }
}

/**
 * Armed.
 *
 * @param ctx the context
 * @returns the availability
 */
const armed: Check = ctx => (isArmed(ctx) ? ENABLED : disabled('flight.reason.disarmed'))

/**
 * Disarmed.
 *
 * @param ctx the context
 * @returns the availability
 */
const disarmed: Check = ctx => (isArmed(ctx) ? disabled('flight.reason.armed') : ENABLED)

/**
 * In GUIDED.
 *
 * @param ctx the context
 * @returns the availability
 */
/**
 * The preconditions as a command's `isEnabled`.
 *
 * @param checks the preconditions
 * @returns the function
 */
function when(...checks: Check[]): (ctx: FlightContext) => Availability {
  return ctx => allOf(ctx, checks)
}

/**
 * The palette's rows of the mode command: one per mode.
 *
 * @param ctx the context
 * @returns the rows
 */
function modeEntries(ctx: FlightContext): Entry[] {
  return modesOf(ctx).map(({ value, label }) => ({
    id: 'vehicle.mode', args: { mode: value }, label: ctx.say('cmd.vehicle.modeOf', { mode: label }),
  }))
}

/** MAV_STATE_CRITICAL: what ArduPilot says in a failsafe. */
const CRITICAL = 5

/**
 * Whether the vehicle is in a failsafe.
 *
 * @param ctx the context
 * @returns true when it says so
 */
function inFailsafe(ctx: FlightContext): boolean {
  return ctx.vehicle.state.value.heartbeat?.systemStatus === CRITICAL
}

/**
 * Arm and disarm.
 *
 * @returns the commands
 */
function armingCommands(): Command<FlightContext>[] {
  return [{
    id: 'vehicle.arm', labelKey: 'cmd.vehicle.arm', groupKey: GROUP, dangerous: true, weight: 85,
    isEnabled: when(linked, disarmed),
    confirmation: () => ({ titleKey: 'cmd.vehicle.armTitle', bodyKey: 'cmd.vehicle.armBody', hold: true }),
    run: async ctx => {
      const outcome = report(ctx, await ctx.vehicle.arm())
      if (!outcome.ok && ctx.screen.value === 'flight') {
        await showArming(ctx)
      }

      return outcome
    },
  }, {
    id: 'vehicle.disarm', labelKey: 'cmd.vehicle.disarm', groupKey: GROUP, dangerous: true, weight: 85,
    isEnabled: when(linked, armed),
    confirmation: () => ({ titleKey: 'cmd.vehicle.disarmTitle', bodyKey: 'cmd.vehicle.disarmBody', hold: true }),
    run: async ctx => report(ctx, await ctx.vehicle.disarm()),
  }]
}

/**
 * The vehicle's commands.
 *
 * @returns the commands (`vehicle.takeoff` is to be registered as a pair)
 */
export function vehicleCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const mode: Command<FlightContext> = {
    id: 'vehicle.mode', labelKey: 'cmd.vehicle.mode', groupKey: GROUP, weight: 80, args: MODE_ARGS, entries: modeEntries,
    isEnabled: (ctx, args) => allOf(ctx, [linked, () => (args.mode === undefined ? ENABLED : hasMode(ctx, args.mode))]),
    // The vehicle does what is safe in a failsafe: whoever takes it out of that is asked.
    dangerous: true,
    confirmation: ctx => (inFailsafe(ctx) ? { titleKey: 'cmd.vehicle.modeTitle', bodyKey: 'cmd.vehicle.modeBody' } : null),
    run: async (ctx, args) => report(ctx, await ctx.vehicle.setMode(Number(args.mode))),
  }
  const takeoff: Command<FlightContext> = {
    id: 'vehicle.takeoff', labelKey: 'cmd.vehicle.takeoff', buttonLabelKey: 'cmd.vehicle.takeoffButton', groupKey: GROUP,
    weight: 70, args: TAKEOFF_ARGS,
    isEnabled: when(linked, armed),
    run: async (ctx, args) => {
      if (await takeGuided(ctx)) {
        report(ctx, await ctx.vehicle.takeoff(Number(args.altitude)))
      }
    },
  }

  return { commands: [...armingCommands(), mode, selectCommand()], pairs: [takeoff] }
}
