// The commands of the fences, the rally points and the polygon of the Flight Planner.
import type { ControlOutcome, MissionKind } from '@flight-deck/contract'
import { type ArgsSchema, type Command, type Confirmation, ENABLED, disabled } from '@flight-deck/commands'
import {
  type Areas, type FenceKind, NO_AREAS, WaypointFileError, type WireItem, fencesFromWire, fencesToWire, formatAreas,
  parseAreas, rallyFromWire, rallyToWire,
} from '@flight-deck/mission'
import { LAYERS, type Layer } from '../plan/areas'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.mission'

/** The lists of the areas that are kept on a vehicle. */
type AreaKind = Exclude<MissionKind, 'mission'>

/** The argument that says whether a fence is to stay in or out of. */
const KIND_ARGS: ArgsSchema = {
  kind: {
    type: 'enum', labelKey: 'plan.area.kind',
    options: (['inclusion', 'exclusion'] as const).map(value => ({ value, labelKey: `plan.area.${value}` })),
  },
}

const idle: Check = ctx => (ctx.mission.progress.value === null ? ENABLED : disabled('mission.busy'))
const sound: Check = ctx => (ctx.areas.sound.value ? ENABLED : disabled('plan.area.unsound'))

/** The items of each list, as they are written. */
const TO_WIRE: Readonly<Record<AreaKind, (ctx: FlightContext) => WireItem[]>> = {
  fence: ctx => fencesToWire(ctx.areas.areas.value),
  rally: ctx => rallyToWire(ctx.areas.areas.value.rally),
}

/** What each list read is put in the planner as. */
const FROM_WIRE: Readonly<Record<AreaKind, (items: WireItem[]) => Parameters<FlightContext['areas']['change']>[0]>> = {
  fence: items => fencesFromWire(items),
  rally: items => ({ rally: rallyFromWire(items) }),
}

/**
 * Shows a layer of the planner.
 *
 * @param ctx the context
 * @param layer the layer
 * @returns done
 */
function show(ctx: FlightContext, layer: Layer): Promise<void> {
  ctx.areas.layer.value = layer
  ctx.areas.drawing.value = null
  ctx.plan.adding.value = false

  return ctx.go('plan')
}

/**
 * Tells how a transfer ended.
 *
 * @param ctx the context
 * @param outcome how
 * @param key the message when it went well
 * @param count how many items
 */
function tell(ctx: FlightContext, outcome: ControlOutcome, key: string, count: number): void {
  if (report(ctx, outcome).ok) {
    ctx.toasts.push({ id: key, severity: 'success', text: ctx.say(key, { count }) })
  }
}

/**
 * Reads a list from the vehicle.
 *
 * @param ctx the context
 * @param kind the list
 */
async function read(ctx: FlightContext, kind: AreaKind): Promise<void> {
  const outcome = await ctx.mission.read(kind)
  if (outcome.ok) {
    ctx.areas.change(FROM_WIRE[kind](outcome.items))
    await show(ctx, kind)
  }
  tell(ctx, outcome.ok ? { ok: true } : outcome, `plan.area.readDone.${kind}`, outcome.ok ? outcome.items.length : 0)
}

/**
 * Writes a list to the vehicle.
 *
 * @param ctx the context
 * @param kind the list
 */
async function write(ctx: FlightContext, kind: AreaKind): Promise<void> {
  const items = TO_WIRE[kind](ctx)
  tell(ctx, await ctx.mission.write(items, kind), `plan.area.writeDone.${kind}`, items.length)
}

/**
 * What is asked before a list is written: that the vehicle is armed, or that nothing is written (which takes the vehicle's away).
 *
 * @param ctx the context
 * @param kind the list
 * @returns the question, or null
 */
function question(ctx: FlightContext, kind: AreaKind): Confirmation | null {
  const why = isArmed(ctx) ? 'armed' : TO_WIRE[kind](ctx).length === 0 ? 'empty' : null

  return why && { titleKey: `plan.area.confirm.${kind}`, bodyKey: `plan.area.confirm.${why}`, hold: isArmed(ctx) }
}

/**
 * The commands that read and write a list.
 *
 * @param kind the list
 * @returns the commands
 */
function transfers(kind: AreaKind): Command<FlightContext>[] {
  return [
    {
      id: `${kind}.read`, labelKey: `cmd.${kind}.read`, groupKey: GROUP, icon: 'download',
      isEnabled: ctx => allOf(ctx, [linked, idle]), run: ctx => read(ctx, kind),
    },
    {
      id: `${kind}.write`, labelKey: `cmd.${kind}.write`, groupKey: GROUP, icon: 'upload', dangerous: true,
      confirmation: ctx => question(ctx, kind),
      isEnabled: ctx => allOf(ctx, kind === 'fence' ? [linked, idle, sound] : [linked, idle]), run: ctx => write(ctx, kind),
    },
  ]
}

/**
 * The commands that draw.
 *
 * @returns the commands
 */
function drawing(): Command<FlightContext>[] {
  const draw = (id: string, layer: Layer, run: (ctx: FlightContext, kind: FenceKind) => void): Command<FlightContext> => ({
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: () => ENABLED,
    ...['fence.polygon', 'fence.circle'].includes(id) ? { args: KIND_ARGS, listed: false } : {},
    run: async (ctx, args) => {
      await show(ctx, layer)
      run(ctx, args.kind as FenceKind)
    },
  })

  return [
    draw('fence.polygon', 'fence', (ctx, kind) => ctx.areas.beginFence(kind)),
    draw('fence.circle', 'fence', (ctx, kind) => {
      ctx.areas.drawing.value = { what: 'circle', kind }
    }),
    draw('fence.return', 'fence', ctx => {
      ctx.areas.drawing.value = { what: 'return' }
    }),
    draw('rally.draw', 'rally', ctx => {
      ctx.areas.drawing.value = { what: 'rally' }
    }),
    draw('polygon.draw', 'polygon', ctx => {
      ctx.areas.drawing.value = { what: 'polygon' }
    }),
  ]
}

/**
 * Takes out everything of the layer shown.
 *
 * @param ctx the context
 */
function clear(ctx: FlightContext): void {
  const { fences, returnPoint, rally, polygon } = NO_AREAS
  // (the next polygon is another survey's)
  if (ctx.areas.layer.value === 'polygon') {
    ctx.patterns.newSurvey()
  }
  const none = { mission: {}, fence: { fences, returnPoint }, rally: { rally }, polygon: { polygon } }
  ctx.areas.change(none[ctx.areas.layer.value])
  ctx.areas.drawing.value = null
}

/**
 * Which of the files is meant.
 *
 * @param ctx the context
 * @returns the layer shown when it is one, else the fences
 */
function fileKind(ctx: FlightContext): AreaKind {
  return ctx.areas.layer.value === 'rally' ? 'rally' : 'fence'
}

/**
 * Reads a file.
 *
 * @param kind what of
 * @param text the file
 * @returns what it has, or null for nothing
 */
function readFile(kind: AreaKind, text: string): Partial<Areas> | null {
  try {
    return parseAreas(kind, text)
  } catch (error) {
    if (error instanceof WaypointFileError) {
      return null
    }
    throw error
  }
}

/**
 * Takes the fences or the rally points of a file.
 *
 * @param ctx the context
 */
async function open(ctx: FlightContext): Promise<void> {
  const text = await ctx.files.open('.waypoints,.txt,.fen,.ral')
  if (text === null) {
    return
  }
  const found = readFile(fileKind(ctx), text)
  if (found === null) {
    report(ctx, { ok: false, reasonKey: 'plan.area.notAFile' })
  } else {
    ctx.areas.change(found)
  }
}

/**
 * The commands of files.
 *
 * @returns the commands
 */
function files(): Command<FlightContext>[] {
  return [
    { id: 'area.open', labelKey: 'cmd.area.open', groupKey: GROUP, listed: false, isEnabled: () => ENABLED, run: open },
    {
      id: 'area.save', labelKey: 'cmd.area.save', groupKey: GROUP, listed: false, isEnabled: () => ENABLED,
      run: ctx => ctx.files.save(`${fileKind(ctx)}.waypoints`, formatAreas(fileKind(ctx), ctx.areas.areas.value)),
    },
  ]
}

/**
 * The commands of the areas.
 *
 * @returns the commands
 */
export function areaCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'plan.layer', labelKey: 'cmd.plan.layer', groupKey: GROUP, isEnabled: () => ENABLED,
      args: {
        layer: {
          type: 'enum', labelKey: 'cmd.plan.layerArg', options: LAYERS.map(value => ({ value, labelKey: `plan.layer.${value}` })),
        },
      },
      entries: ctx => LAYERS.map(layer => ({
        id: 'plan.layer', args: { layer }, label: ctx.say('cmd.plan.layerOf', { layer: ctx.say(`plan.layer.${layer}`) }),
      })),
      run: (ctx, args) => show(ctx, args.layer as Layer),
    },
    ...drawing(),
    {
      id: 'area.done', labelKey: 'cmd.area.done', groupKey: GROUP, listed: false, isEnabled: () => ENABLED,
      run: ctx => {
        ctx.areas.drawing.value = null
      },
    },
    ...files(),
    { id: 'area.clear', labelKey: 'cmd.area.clear', groupKey: GROUP, listed: false, isEnabled: () => ENABLED, run: clear },
    ...transfers('fence'),
    ...transfers('rally'),
  ]
}
