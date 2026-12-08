// The commands of the patterns that are made on the map (landings, searches, what goes round a building), and those that move the
// whole mission.
import { type Args, type Command, ENABLED, disabled } from '@flight-deck/commands'
import {
  type BareItem, PATTERN_KINDS, type PatternKind, type PlanItem, type Position, anyPlaceOf, middleOf, shiftedItem,
} from '@flight-deck/mission'
import type { Draft } from '../plan/patterns'
import { type Check, type FlightContext, allOf } from './context'
import { putPattern } from './survey'

/** The group of the commands. */
const GROUP = 'cmd.group.mission'

/** MAV_CMD_NAV_RETURN_TO_LAUNCH. */
const RETURN = 20

const drafted: Check = ctx => (ctx.patterns.draft.value === null ? disabled('plan.reason.noPattern') : ENABLED)
const placed: Check = ctx => (Number(ctx.patterns.draft.value?.points.length) > 0 ? ENABLED : disabled('plan.pattern.click'))
const safe: Check = ctx => (ctx.patterns.items.value === null ? disabled('plan.reason.tooClose') : ENABLED)
const outlined: Check = ctx => (ctx.areas.areas.value.polygon.length >= 3 ? ENABLED : disabled('plan.reason.noPolygon'))
const pressed: Check = ctx => (ctx.pressed.value === null ? disabled('plan.reason.notPressed') : ENABLED)

/**
 * The places of the marked items, or of all when none is.
 *
 * @param ctx the context
 * @returns the places
 */
function places(ctx: FlightContext): Position[] {
  const marked = ctx.plan.marked.value

  return ctx.plan.plan.value.items.filter(({ id }) => marked.size === 0 || marked.has(id)).map(anyPlaceOf)
    .filter(at => at !== null)
}

const movable: Check = ctx => (places(ctx).length > 0 ? ENABLED : disabled('plan.reason.empty'))

/**
 * The number of the pattern the selected item is of, while that can be made anew.
 *
 * @param ctx the context
 * @returns the number, or undefined
 */
function patternOf(ctx: FlightContext): number | undefined {
  const id = ctx.plan.plan.value.items.find(item => item.id === ctx.plan.selected.value)?.pattern

  return id !== undefined && ctx.patterns.made.value.has(id) ? id : undefined
}

const changeable: Check = ctx => (patternOf(ctx) === undefined ? disabled('plan.reason.noPattern') : ENABLED)

/**
 * Whether a pattern is a landing.
 *
 * @param kind the pattern
 * @returns true when it is
 */
function isLanding(kind: PatternKind): boolean {
  return ['landing', 'vtolLanding'].includes(kind)
}

/**
 * What a pattern begins with because of the vehicle: a Plane that returns by a landing has one for that.
 *
 * @param ctx the context
 * @param kind the pattern
 * @returns the values
 */
function firstValues(ctx: FlightContext, kind: PatternKind): Record<string, number> {
  const returns = Number(ctx.params.values.value.get('RTL_AUTOLAND')?.value) > 0

  return isLanding(kind) && returns ? { returns: 1 } : {}
}

/**
 * Begins a pattern: round the polygon, where the map is pressed, or where it is clicked next.
 *
 * @param ctx the context
 * @param kind the pattern
 * @param args whether it is where the map is pressed
 */
async function begin(ctx: FlightContext, kind: PatternKind, args: Args): Promise<void> {
  const here = args.here === true && ctx.pressed.value ? [ctx.pressed.value] : []
  ctx.patterns.begin(kind, kind === 'structure' ? ctx.areas.areas.value.polygon : here, firstValues(ctx, kind))
  ctx.areas.layer.value = 'mission'
  ctx.areas.drawing.value = null
  ctx.plan.adding.value = false
  await ctx.go('plan')
}

/**
 * The mission a pattern goes into: without the return at its end, when a new landing comes there.
 *
 * @param ctx the context
 * @param draft the pattern
 * @returns the items
 */
function missionFor(ctx: FlightContext, draft: Draft): readonly PlanItem[] {
  const { items } = ctx.plan.plan.value
  const replaces = [
    isLanding(draft.kind),
    items.every(({ pattern }) => pattern !== draft.id),
    items.at(-1)?.command === RETURN,
  ]

  return replaces.every(Boolean) ? items.slice(0, -1) : items
}

/**
 * Puts the pattern in the mission.
 *
 * @param ctx the context
 */
async function put(ctx: FlightContext): Promise<void> {
  const draft = ctx.patterns.draft.value!
  const items: BareItem[] = ctx.patterns.items.value!
  ctx.patterns.keep(draft.id, draft)
  ctx.patterns.draft.value = null
  await putPattern(ctx, draft.id, items, missionFor(ctx, draft))
}

/**
 * Takes up again the pattern the selected item is of.
 *
 * @param ctx the context
 */
function change(ctx: FlightContext): void {
  const id = patternOf(ctx)!
  const made = ctx.patterns.made.value.get(id)!
  if (made.kind !== 'survey') {
    ctx.patterns.draft.value = made

    return
  }
  ctx.patterns.survey.value = id
  ctx.areas.change({ polygon: made.polygon })
  ctx.areas.survey.value = made.form ?? ctx.areas.survey.value
  ctx.areas.layer.value = 'polygon'
}

/**
 * Moves the marked items, or all; patterns that are moved are plain items from then on.
 *
 * @param ctx the context
 * @param from a place
 * @param to where it goes
 * @param turn how far they are turned (degrees)
 */
function shift(ctx: FlightContext, from: Position, to: Position, turn: number): void {
  const marked = ctx.plan.marked.value
  const moved = ctx.plan.plan.value.items.filter(({ id }) => marked.size === 0 || marked.has(id))
  ctx.patterns.forget(moved.map(({ pattern }) => pattern))
  ctx.plan.changeEach(item => shiftedItem(item, { from, to, turn }), 'plan.edit.move')
}

/**
 * Where the mission is turned about, and moved from: the selected item, or the middle.
 *
 * @param ctx the context
 * @returns the place
 */
function pivot(ctx: FlightContext): Position {
  const selected = ctx.plan.plan.value.items.find(item => item.id === ctx.plan.selected.value)

  return (selected && anyPlaceOf(selected)) ?? middleOf(places(ctx))
}

/**
 * The commands.
 *
 * @returns them, and those to be registered as pairs
 */
export function patternCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const plain = (id: string, checks: Check[], run: Command<FlightContext>['run']): Command<FlightContext> => ({
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: ctx => allOf(ctx, checks), run,
  })

  return {
    commands: [
      ...PATTERN_KINDS.map(kind => ({
        ...plain(`pattern.${kind}`, kind === 'structure' ? [outlined] : [], (ctx, args) => begin(ctx, kind, args)),
        args: { here: { type: 'boolean' as const, labelKey: 'cmd.mission.addHere', optional: true } },
      })),
      { ...plain('pattern.put', [drafted, placed, safe], put), listed: false },
      {
        ...plain('pattern.cancel', [drafted], ctx => {
          ctx.patterns.draft.value = null
        }), listed: false,
      },
      plain('pattern.change', [changeable], change),
      { ...plain('mission.moveHere', [pressed, movable], ctx => shift(ctx, pivot(ctx), ctx.pressed.value!, 0)), listed: false },
    ],
    pairs: [{
      ...plain('mission.rotate', [movable], (ctx, args) => shift(ctx, pivot(ctx), pivot(ctx), Number(args.angle))),
      args: { angle: { type: 'number', labelKey: 'cmd.survey.arg.textAngle', min: -360, max: 360, unit: '°' } },
    }],
  }
}
