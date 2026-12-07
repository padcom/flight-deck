// Commands of a flight that are more than one request: going on with a mission, the radius of a loiter; and the track on the map.
import { modeFamilyOf } from '@flight-deck/contract'
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { resumed } from '../plan/resume'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/** AUTO's number, by the kind of vehicle. */
const AUTO: Readonly<Record<string, number>> = { copter: 3, plane: 10, rover: 10, sub: 3, tracker: 10 }

/** The parameters that are the radius of a loiter (Plane's, Rover's). */
const RADII = ['WP_LOITER_RAD', 'LOIT_RADIUS']

const idle: Check = ctx => (ctx.mission.progress.value === null ? ENABLED : disabled('mission.busy'))

/**
 * The parameter that is the radius of a loiter.
 *
 * @param ctx the context
 * @returns its name, if the vehicle has one
 */
function radiusOf(ctx: FlightContext): string | undefined {
  return RADII.find(name => ctx.params.has(name))
}

const round: Check = ctx => (radiusOf(ctx) === undefined ? disabled('flight.reason.noRadius') : ENABLED)

/**
 * Begins the mission that was written: in AUTO when the vehicle is armed; else that is the user's to do.
 *
 * @param ctx the context
 */
async function begin(ctx: FlightContext): Promise<void> {
  const { heartbeat } = ctx.vehicle.state.value
  if (!report(ctx, await ctx.vehicle.act({ do: 'missionCurrent', seq: 1, restart: false })).ok) {
    return
  }
  if (isArmed(ctx)) {
    const auto = AUTO[modeFamilyOf(heartbeat!.type)]
    report(ctx, auto === undefined ? { ok: false, reasonKey: 'flight.reason.noMode' } : await ctx.vehicle.setMode(auto))
  } else {
    ctx.toasts.push({ id: 'mission.resume', severity: 'info', long: true, text: ctx.say('mission.resumeReady') })
  }
}

/**
 * Writes the rest of the vehicle's mission to it.
 *
 * @param ctx the context
 * @param from the number of the item it begins with
 * @returns whether it did
 */
async function writeRest(ctx: FlightContext, from: number): Promise<boolean> {
  const read = await ctx.mission.read()
  if (!read.ok) {
    return report(ctx, read).ok
  }
  const items = from > read.items.length ? null : resumed(read.items, from)
  const refused = { ok: false, reasonKey: 'mission.reason.resume' } as const

  return report(ctx, items === null ? refused : await ctx.mission.write(items)).ok
}

/**
 * The command that goes on with a mission.
 *
 * @returns the command
 */
function resumeCommand(): Command<FlightContext> {
  return {
    id: 'mission.resume', labelKey: 'cmd.mission.resume', buttonLabelKey: 'cmd.mission.resumeButton',
    groupKey: 'cmd.group.vehicle', weight: 40,
    args: { seq: { type: 'number', labelKey: 'cmd.act.seq', integer: true, min: 1, max: 2000 } },
    dangerous: true,
    confirmation: ctx => ({
      titleKey: 'cmd.mission.resumeTitle',
      bodyKey: isArmed(ctx) ? 'cmd.mission.resumeBodyArmed' : 'cmd.mission.resumeBody',
      hold: isArmed(ctx),
    }),
    isEnabled: ctx => allOf(ctx, [linked, idle]),
    run: async (ctx, args) => {
      if (await writeRest(ctx, Number(args.seq))) {
        await begin(ctx)
      }
    },
  }
}

/**
 * The command that sets the radius of a loiter.
 *
 * @returns the command
 */
function radiusCommand(): Command<FlightContext> {
  return {
    id: 'vehicle.loiterRadius', labelKey: 'cmd.vehicle.loiterRadius', groupKey: 'cmd.group.vehicle', weight: 40,
    // (a plane's is negative for the other way round)
    args: { radius: { type: 'number', labelKey: 'cmd.act.radius', min: -32_767, max: 32_767, unit: 'm' } },
    isEnabled: ctx => allOf(ctx, [linked, round]),
    run: async (ctx, args) => {
      const name = radiusOf(ctx)!
      ctx.params.draft(name, Number(args.radius))
      const outcome = await ctx.params.write(name)
      if (outcome?.ok === false) {
        report(ctx, { ok: false, reasonKey: 'flight.reason.radius' })
      }
    },
  }
}

/**
 * The commands.
 *
 * @returns them, and those to be registered as pairs
 */
export function flyingCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  return {
    commands: [{
      id: 'map.clearTrack', labelKey: 'cmd.map.clearTrack', groupKey: 'cmd.group.view', isEnabled: () => ENABLED,
      run: ({ cleared }) => {
        cleared.value += 1
      },
    }],
    pairs: [resumeCommand(), radiusCommand()],
  }
}
