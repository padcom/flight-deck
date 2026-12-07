// The commands of Flight Data's map where it is pressed: points of interest, and home and the EKF's origin on the ground there.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { VehicleAction } from '@flight-deck/contract'
import type { Position } from '@flight-deck/mission'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { pointsText, readPoints } from '../flight/points'
import { type Check, type FlightContext, allOf, linked, report } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.view'

const pressed: Check = ctx => (ctx.pressed.value === null ? disabled('plan.reason.notPressed') : ENABLED)
const some: Check = ctx => (ctx.points.value.length > 0 ? ENABLED : disabled('flight.reason.noPoints'))

/** What the dialogs offer, by command. */
export const POINT_CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'point.remove': ctx => Promise.resolve({
    point: ctx.points.value.map(({ name }, i) => ({ value: String(i), label: name })),
  }),
}

/**
 * Has the vehicle do something about the ground where the map is pressed.
 *
 * @param id the command
 * @param what what
 * @returns the command
 */
function onGround(id: string, what: 'home' | 'origin'): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, groupKey: 'cmd.group.vehicle', listed: false, dangerous: true,
    confirmation: () => ({ titleKey: `cmd.${id}Title`, bodyKey: `cmd.${id}Body` }),
    isEnabled: ctx => allOf(ctx, [linked, pressed]),
    run: async ctx => {
      const { lat, lon } = ctx.pressed.value!
      const [alt] = await ctx.tools.ground.heights([{ lat, lon }])
      const action: VehicleAction | null = typeof alt === 'number' ? { do: what, lat, lon, alt } : null
      report(ctx, action === null ? { ok: false, reasonKey: 'plan.reason.noGround' } : await ctx.vehicle.act(action))
    },
  }
}

/**
 * Takes the points of a file.
 *
 * @param ctx the context
 */
async function open(ctx: FlightContext): Promise<void> {
  const text = await ctx.files.open('.txt,.poi')
  const read = text === null ? [] : readPoints(text)
  ctx.points.value = [...ctx.points.value, ...read]

  if (text !== null && read.length === 0) {
    report(ctx, { ok: false, reasonKey: 'flight.reason.noPointsFile' })
  }
}

/**
 * Says where the antenna tracker stands.
 *
 * @param ctx the context
 * @param place where (null: at home)
 */
function placeTracker(ctx: FlightContext, place: Position | null): void {
  const { setup } = ctx.tools.tracker
  const rest = { ...setup.value }
  delete rest.place
  setup.value = place === null ? rest : { ...rest, place: { lat: place.lat, lon: place.lon } }
}

/**
 * The commands.
 *
 * @returns them, and those to be registered as pairs
 */
export function pointCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const base = (id: string, checks: Check[]) => ({
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: (ctx: FlightContext) => allOf(ctx, checks),
  })

  return {
    commands: [
      onGround('vehicle.homeThere', 'home'),
      { ...base('tracker.here', [pressed]), run: ctx => placeTracker(ctx, ctx.pressed.value) },
      { ...base('tracker.home', []), run: ctx => placeTracker(ctx, null) },
      onGround('vehicle.origin', 'origin'),
      { ...base('point.save', [some]), run: ctx => ctx.files.save('points.txt', pointsText(ctx.points.value)) },
      { ...base('point.open', []), run: open },
    ],
    pairs: [{
      ...base('point.add', [pressed]), args: { name: { type: 'string', labelKey: 'cmd.point.nameArg' } },
      run: (ctx, args) => {
        ctx.points.value = [...ctx.points.value, { ...ctx.pressed.value!, name: String(args.name) }]
      },
    }, {
      ...base('point.remove', [some]), args: { point: { type: 'string', labelKey: 'cmd.point.nameArg' } },
      run: (ctx, args) => {
        ctx.points.value = ctx.points.value.filter((_, i) => String(i) !== args.point)
      },
    }],
  }
}
