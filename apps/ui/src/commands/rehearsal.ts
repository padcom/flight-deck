// The commands of the rehearsal of a mission: it is flown in ArduPilot's simulator, on this computer.
// Nothing is sent to the vehicle.
import { type Args, type Command, disabled, ENABLED } from '@flight-deck/commands'
import { type ControlOutcome, type ModeFamily, type RehearsalKind, modeFamilyOf } from '@flight-deck/contract'
import { type Position, durationOf, fencesToWire, rallyToWire, toWire } from '@flight-deck/mission'
import { limitsOf, zonesOf } from '../plan/checks'
import { FIRST_PACE, paceOf, paceSetting } from '../plan/pace'
import { radiusFrom } from '../plan/radii'
import type { RehearsalBasis } from '../plan/rehearsal'
import { persisted } from '../settings'
import { type Check, type FlightContext, allOf, report } from './context'
import { given } from './tools'

/** The vehicles. */
const KINDS = ['copter', 'plane', 'quadplane', 'rover', 'sub'] as const

/** What is asked at first. */
export const REHEARSAL_DEFAULTS: Args = { kind: 'copter', wind: 0, from: 270, low: 10 }

/** However long a mission was thought to take, it may take three times as long and this (s). */
const SPARE_S = 600

const named = given(ctx => ctx.tools.link.sitlForm.value.program !== '', 'rehearsal.reason.unnamed')
const idle = given(ctx => !ctx.tools.rehearsal.running(), 'rehearsal.reason.running')
const runs = given(ctx => ctx.tools.rehearsal.running(), 'rehearsal.reason.not')
const some = given(ctx => ctx.plan.pins.value.length > 0, 'plan.reason.empty')
const sound: Check = ctx => (
  ctx.plan.problems.value.some(({ level }) => level === 'error') ? disabled('plan.reason.errors') : ENABLED
)
const fenced = given(ctx => ctx.areas.sound.value, 'plan.area.unsound')

/**
 * The kind of the vehicle that is connected.
 *
 * @param ctx the context
 * @returns the kind, or none when there is none, or it flies no missions
 */
export function rehearsalNow(ctx: FlightContext): Args {
  const { heartbeat } = ctx.vehicle.state.value
  const family: ModeFamily | null = heartbeat === null ? null : modeFamilyOf(heartbeat.type)
  const quad = Number(ctx.params.values.value.get('Q_ENABLE')?.value) > 0
  const kind = KINDS.find(one => one === (family === 'plane' && quad ? 'quadplane' : family))

  return kind === undefined ? {} : { kind }
}

/**
 * Where the mission begins.
 *
 * @param ctx the context
 * @returns home (the vehicle's, else the one planned, else the mission's first place), and its height above the sea
 */
async function homeOf(ctx: FlightContext): Promise<Position & { alt: number }> {
  const { lat: south, lon: west } = ctx.plan.pins.value[0]!
  const home = ctx.vehicle.state.value.home ?? ctx.plan.home.value ?? { lat: south, lon: west }
  const { lat, lon } = home
  const [ground] = await ctx.tools.ground.heights([{ lat, lon }])

  const alts = [(home as { alt?: number }).alt, ground, 0]

  return { lat, lon, alt: alts.find(alt => typeof alt === 'number')! }
}

/**
 * What a rehearsal is judged by.
 *
 * @param ctx the context
 * @param kind the vehicle
 * @param home where it begins
 * @param low how low it may come (m)
 * @returns it
 */
function basisOf(ctx: FlightContext, kind: RehearsalKind, home: Position & { alt: number }, low: number): RehearsalBasis {
  const { plan: { plan }, areas: { areas }, params: { values }, layers } = ctx
  const pace = persisted(localStorage, 'flight-deck:pace', FIRST_PACE, paceSetting)
  const loiter = Math.abs(Number(radiusFrom(values.value, 'loiter')?.metres ?? 0))

  return {
    kind, home, low, own: values.value.size > 0, items: plan.value.items.map(item => ({ ...item })),
    estimate: durationOf(plan.value, home, paceOf(values.value, pace.value.speed)),
    bounds: { ...limitsOf(values.value), fences: areas.value.fences, zones: zonesOf(layers.value), loiter, home },
  }
}

/**
 * Rehearses the mission.
 *
 * @param ctx the context
 * @param args what was asked
 * @returns whether it began
 */
async function rehearse(ctx: FlightContext, args: Args): Promise<ControlOutcome> {
  const [kind, home] = [args.kind as RehearsalKind, await homeOf(ctx)]
  const basis = basisOf(ctx, kind, home, Number(args.low))
  const areas = ctx.areas.areas.value
  ctx.tools.ground.profile.value = null
  await ctx.go('plan')
  ctx.tools.ground.show([home, ...ctx.plan.pins.value])

  return ctx.tools.rehearsal.start({
    kind, home, program: ctx.tools.link.sitlForm.value.program, wind: { from: Number(args.from), speed: Number(args.wind) },
    most: basis.estimate.seconds * 3 + SPARE_S,
    params: [...ctx.params.values.value.values()].map(({ name, value }) => ({ name, value })),
    mission: ctx.plan.plan.value.items.map(toWire), fence: fencesToWire(areas), rally: rallyToWire(areas.rally),
  }, basis)
}

/**
 * The commands of the rehearsal.
 *
 * @returns the commands, and those to be registered as pairs
 */
export function rehearsalCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const plain = (id: string, checks: Check[], run: Command<FlightContext>['run']): Command<FlightContext> => ({
    id, labelKey: `cmd.${id}`, groupKey: 'cmd.group.mission', isEnabled: ctx => allOf(ctx, checks), run,
  })

  const start = plain('mission.rehearse', [named, idle, some, sound, fenced], async (ctx, args) => (
    report(ctx, await rehearse(ctx, args))
  ))

  return {
    commands: [
      plain('mission.rehearseStop', [runs], async ctx => report(ctx, await ctx.tools.rehearsal.stop())),
      { ...plain('mission.rehearseHide', [idle], ctx => ctx.tools.rehearsal.hide()), listed: false },
    ],
    pairs: [{
      ...start,
      args: {
        kind: {
          type: 'enum', labelKey: 'rehearsal.arg.kind',
          options: KINDS.map(value => ({ value, labelKey: `rehearsal.kind.${value}` })),
        },
        wind: { type: 'number', labelKey: 'rehearsal.arg.wind', min: 0, max: 30, unit: 'm/s' },
        from: { type: 'number', labelKey: 'rehearsal.arg.from', min: 0, max: 360, unit: '°' },
        low: { type: 'number', labelKey: 'rehearsal.arg.low', min: 0, max: 1000, unit: 'm' },
      },
    }],
  }
}
