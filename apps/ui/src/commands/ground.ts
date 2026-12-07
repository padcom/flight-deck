// The commands of the ground: the mission seen from the side, altitudes over the ground, the mission as KML, and distances.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { FRAME_ABOVE_HOME, type Position, distanceBetween, formatKml, placeOf } from '@flight-deck/mission'
import { type Check, type FlightContext, allOf, report } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.mission'

const routed: Check = ctx => (ctx.plan.pins.value.length > 1 ? ENABLED : disabled('plan.reason.noLegs'))
const pressed: Check = ctx => (ctx.pressed.value === null ? disabled('plan.reason.notPressed') : ENABLED)

/**
 * Where the mission's altitudes are counted from.
 *
 * @param ctx the context
 * @param first the mission's first place
 * @returns the vehicle's home, else the one planned, else the first place
 */
function homeOf(ctx: FlightContext, first: Position): Position {
  return ctx.vehicle.state.value.home ?? ctx.plan.home.value ?? first
}

/**
 * Puts every waypoint at a height over the ground under it.
 *
 * @param ctx the context
 * @param height the height (m)
 */
async function overGround(ctx: FlightContext, height: number): Promise<void> {
  const { items } = ctx.plan.plan.value
  const places = items.map(placeOf)
  const known = places.filter(place => place !== null)
  const [home = null, ...grounds] = await ctx.tools.ground.heights([homeOf(ctx, known[0]!), ...known])
  if (home === null || grounds.includes(null)) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noGround' })

    return
  }
  const alts = new Map<Position | null, number>(known.map((place, i) => [place, Math.round(grounds[i]! - home + height)]))
  ctx.plan.replace(items.map((item, i) => {
    const alt = alts.get(places[i]!)

    return alt === undefined ? item : { ...item, alt, frame: FRAME_ABOVE_HOME }
  }), 'plan.edit.altitudes')
}

/**
 * Plans home where the map is pressed, on the ground there (0 m when that is not known).
 *
 * @param ctx the context
 */
async function planHome(ctx: FlightContext): Promise<void> {
  const { home } = ctx.plan
  const { lat, lon } = ctx.pressed.value!
  const [alt] = await ctx.tools.ground.heights([{ lat, lon }])
  home.value = { lat, lon, alt: alt ?? 0 }

  if (typeof alt !== 'number') {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noGround' })
  }
}

/**
 * Measures from a place to the next.
 *
 * @param ctx the context
 */
function measure(ctx: FlightContext): void {
  const { from } = ctx.tools.ground
  const [a, b] = [from.value, ctx.pressed.value!]
  from.value = a === null ? b : null
  const metres = a === null ? 0 : distanceBetween(a, b)
  const text = a === null ? ctx.say('plan.measure.from') : ctx.say('plan.measure.done', { metres: metres.toFixed(1) })
  ctx.toasts.push({ id: 'map.measure', severity: 'info', text })
}

/**
 * The commands of the ground.
 *
 * @returns the commands, and those to be registered as pairs
 */
export function groundCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const plain = (id: string, checks: Check[], run: Command<FlightContext>['run']): Command<FlightContext> => ({
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: ctx => allOf(ctx, checks), run,
  })

  return {
    commands: [
      plain('mission.elevation', [routed], async ctx => {
        await ctx.tools.ground.look(ctx.plan.plan.value.items, homeOf(ctx, ctx.plan.pins.value[0]!))
      }),
      {
        ...plain('mission.elevationHide', [], ctx => {
          ctx.tools.ground.profile.value = null
        }), listed: false,
      },
      plain('mission.saveKml', [routed], ctx => ctx.files.save('mission.kml', formatKml('Mission', ctx.plan.plan.value.items))),
      { ...plain('mission.planHome', [pressed], planHome), listed: false },
      { ...plain('map.measure', [pressed], measure), listed: false },
    ],
    pairs: [{
      ...plain('mission.overGround', [routed], (ctx, args) => overGround(ctx, Number(args.altitude))),
      args: { altitude: { type: 'number', labelKey: 'cmd.survey.arg.altitude', min: 1, max: 10_000, unit: 'm' } },
    }],
  }
}
