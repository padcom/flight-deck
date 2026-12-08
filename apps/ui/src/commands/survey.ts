// The Flight Planner's commands that make missions (Mission Planner's Auto WP menu): a survey of the polygon, a circle, the
// mission the other way round or at another altitude; and the files polygons and routes are taken from.
import { type Args, type ArgSpec, type ArgsSchema, type Command, ENABLED, disabled } from '@flight-deck/commands'
import {
  type BareItem, FRAME_ABSOLUTE, MAX_ITEMS, type PlanItem, type Position, SURVEY_SHUTTERS, SURVEY_STARTS, type Shape,
  type SurveyPlan, type Tower, type Wall, cameraSpacing, circlePlaces, circleSurvey, formatPolygon,
  grownPolygon, placeOf, longestSide, splineCircle, textPlaces, surveyItems, wallItems, waypointsAt, withPattern,
} from '@flight-deck/mission'
import { speedOf } from '../plan/pace'
import { FIRST_FORM, readSurveyFile, surveyFile } from '../plan/surveyForm'
import { type Check, type FlightContext, allOf, report } from './context'
import { shapesOfFile } from './shapeFiles'

/** The group of the commands. */
const GROUP = 'cmd.group.mission'

/**
 * An argument that is a number.
 *
 * @param name its name
 * @param min the least
 * @param max the most
 * @param unit its unit
 * @returns the argument
 */
function number(name: string, min: number, max: number, unit = 'm'): ArgSpec {
  return { type: 'number', labelKey: `cmd.survey.arg.${name}`, min, max, unit }
}

/**
 * An argument that is one of a few.
 *
 * @param name its name
 * @param values what it may be
 * @returns the argument
 */
function choice(name: 'start' | 'shutter', values: readonly string[]): ArgSpec {
  return {
    type: 'enum', labelKey: `cmd.survey.arg.${name}`, optional: true,
    options: values.map(value => ({ value, labelKey: `plan.survey.${name}s.${value}` })),
  }
}

/** The arguments of every survey. */
const SURVEY_ARGS: ArgsSchema = {
  altitude: number('altitude', 1, 10_000),
  angle: number('angle', -360, 360, '°'),
  overshoot: number('overshoot', 0, 1000),
  takeoff: { type: 'boolean', labelKey: 'cmd.survey.arg.takeoff', optional: true },
  spiral: { type: 'boolean', labelKey: 'plan.survey.spiral', optional: true },
  cross: { type: 'boolean', labelKey: 'plan.survey.cross', optional: true },
  leadIn: { ...number('leadIn', 0, 1000), optional: true },
  overshoot2: { ...number('overshoot2', -1, 1000), optional: true },
  leadIn2: { ...number('leadIn2', -1, 1000), optional: true },
  lanes: { type: 'number', labelKey: 'cmd.survey.arg.lanes', min: 0, max: 100, integer: true, optional: true },
  laps: { type: 'number', labelKey: 'cmd.survey.arg.laps', min: 0, max: 1000, integer: true, optional: true },
  clockwiseLaps: { type: 'number', labelKey: 'cmd.survey.arg.clockwiseLaps', min: -1, max: 1000, integer: true, optional: true },
  delay: { ...number('delay', 0, 3600, 's'), optional: true },
  edge: { type: 'boolean', labelKey: 'plan.survey.edge', optional: true },
  spline: { type: 'boolean', labelKey: 'plan.survey.spline', optional: true },
  land: { type: 'boolean', labelKey: 'plan.survey.land', optional: true },
  corridor: { ...number('corridor', 0, 10_000), optional: true },
  speed: { ...number('speed', 0, 100, 'm/s'), optional: true },
  heading: { ...number('heading', -1, 360, '°'), optional: true },
  split: { type: 'number', labelKey: 'cmd.survey.arg.split', min: 1, max: 100, integer: true, optional: true },
  start: choice('start', SURVEY_STARTS),
  shutter: choice('shutter', SURVEY_SHUTTERS),
  servo: { type: 'number', labelKey: 'cmd.survey.arg.servo', min: 1, max: 32, integer: true, optional: true },
  pwm: { ...number('pwm', 500, 2500, 'µs'), optional: true },
  pwm2: { ...number('pwm2', 500, 2500, 'µs'), optional: true },
  cycle: { ...number('cycle', 0.1, 60, 's'), optional: true },
}

/** The arguments of a survey of so many metres. */
const GRID_ARGS: ArgsSchema = { ...SURVEY_ARGS, spacing: number('spacing', 1, 10_000), trigger: number('trigger', 0, 10_000) }

/** The arguments of a survey for a camera. */
const CAMERA_ARGS: ArgsSchema = {
  ...SURVEY_ARGS,
  sensorWidth: number('sensorWidth', 0.1, 1000, 'mm'),
  sensorHeight: number('sensorHeight', 0.1, 1000, 'mm'),
  focal: number('focal', 0.1, 10_000, 'mm'),
  overlap: number('overlap', 0, 95, '%'),
  sidelap: number('sidelap', 0, 95, '%'),
}

/** The arguments of a circle. */
const CIRCLE_ARGS: ArgsSchema = {
  radius: number('radius', 1, 100_000),
  points: { type: 'number', labelKey: 'cmd.survey.arg.points', min: 3, max: 360, integer: true },
  start: number('start', -360, 360, '°'),
  altitude: number('altitude', 1, 10_000),
  clockwise: { type: 'boolean', labelKey: 'cmd.survey.arg.clockwise', optional: true },
}

/** The arguments of circles above each other. */
const TOWER_ARGS: ArgsSchema = {
  radius: number('radius', 1, 100_000),
  from: number('from', 1, 10_000),
  to: number('to', 1, 10_000),
  step: number('step', 0.5, 1000),
  start: number('start', -360, 360, '°'),
}

/** The arguments of a wall. */
const FACADE_ARGS: ArgsSchema = {
  distance: number('facade', 1, 1000),
  side: {
    type: 'enum', labelKey: 'cmd.survey.arg.side',
    options: (['left', 'right'] as const).map(value => ({ value, labelKey: `plan.survey.sides.${value}` })),
  },
  base: number('base', -1000, 10_000),
  height: number('height', 0, 10_000),
  first: number('first', 0, 10_000),
  step: number('wallStep', 0.5, 1000),
  trigger: number('trigger', 0, 10_000),
  slope: { ...number('slope', 1, 90, '°'), optional: true },
  tilt: { ...number('tilt', -1, 90, '°'), optional: true },
  benches: { type: 'number', labelKey: 'cmd.survey.arg.benches', min: 1, max: 100, integer: true, optional: true },
  berm: { ...number('berm', 0, 1000), optional: true },
  toeRuns: { type: 'number', labelKey: 'cmd.survey.arg.toeRuns', min: 0, max: 100, integer: true, optional: true },
  toeTilt: { ...number('toeTilt', 0, 90, '°'), optional: true },
  corners: { type: 'boolean', labelKey: 'plan.survey.corners', optional: true },
  back: { type: 'boolean', labelKey: 'plan.survey.back', optional: true },
  ...Object.fromEntries(['takeoff', 'land', 'speed', 'delay', 'split', 'shutter', 'servo', 'pwm', 'pwm2', 'cycle']
    .map(name => [name, SURVEY_ARGS[name]!])),
}

/** The arguments of a text. */
const TEXT_ARGS: ArgsSchema = {
  text: { type: 'string', labelKey: 'cmd.survey.arg.text' },
  size: number('size', 1, 10_000),
  angle: number('textAngle', -360, 360, '°'),
  altitude: number('altitude', 1, 10_000),
}

/** What the dialogs start from the first time, by command. */
export const SURVEY_DEFAULTS: Readonly<Record<string, Args>> = {
  'survey.grid': { altitude: 50, angle: 0, overshoot: 0, spacing: 30, trigger: 0, takeoff: true },
  'survey.camera': {
    altitude: 50, angle: 0, overshoot: 0, sensorWidth: 13.2, sensorHeight: 8.8, focal: 8.8, overlap: 75, sidelap: 65,
    takeoff: true,
  },
  'mission.circle': { radius: 50, points: 20, start: 0, altitude: 20, clockwise: true },
  'mission.splineCircle': { radius: 50, from: 5, to: 20, step: 5, start: 0 },
  'mission.circleSurvey': { radius: 20, from: 10, to: 20, step: 5, start: 0, pictures: 12 },
  'mission.text': { text: '', size: 50, angle: 0, altitude: 20 },
  'polygon.grow': { by: 10 },
  'survey.facade': {
    distance: 15, side: 'left', base: 0, height: 20, first: 5, step: 5, trigger: 0, slope: 90, tilt: -1, benches: 1,
    takeoff: true,
  },
  'camera.save': { name: '', pixels: 4000 },
  'mission.altitudes': { altitude: 20 },
  'mission.raise': { by: 10 },
}

const line: Check = ctx => (ctx.areas.areas.value.polygon.length >= 2 ? ENABLED : disabled('plan.reason.noPolygon'))
const polygon: Check = ctx => (ctx.areas.areas.value.polygon.length >= 3 ? ENABLED : disabled('plan.reason.noPolygon'))
const some: Check = ctx => (ctx.plan.plan.value.items.length > 0 ? ENABLED : disabled('plan.reason.empty'))

/**
 * Where a circle goes: the selected item's place, else the vehicle's.
 *
 * @param ctx the context
 * @returns the place, or null
 */
function centreOf(ctx: FlightContext): Position | null {
  const selected = ctx.plan.plan.value.items.find(item => item.id === ctx.plan.selected.value)

  return (selected && placeOf(selected)) ?? ctx.vehicle.state.value.position
}

const centred: Check = ctx => (centreOf(ctx) === null ? disabled('plan.reason.noCentre') : ENABLED)

/**
 * Makes the mission of items.
 *
 * @param ctx the context
 * @param all the items
 * @param labelKey what did it
 */
async function put(ctx: FlightContext, all: readonly BareItem[], labelKey: string): Promise<void> {
  if (all.length > MAX_ITEMS) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.tooMany', reasonParams: { count: all.length, most: MAX_ITEMS } })

    return
  }
  ctx.plan.replace(all, labelKey)
  ctx.areas.layer.value = 'mission'
  await ctx.go('plan')
}

/**
 * Puts items after the mission's.
 *
 * @param ctx the context
 * @param items the items
 * @param labelKey what did it
 */
export async function append(ctx: FlightContext, items: readonly BareItem[], labelKey: string): Promise<void> {
  if (items.length === 0) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noRoute' })
  } else {
    await put(ctx, [...ctx.plan.plan.value.items, ...items], labelKey)
  }
}

/**
 * Puts a pattern's items in the mission, in place of those it has there.
 *
 * @param ctx the context
 * @param id the pattern
 * @param items the items
 * @param mission the mission they go into
 * @returns done
 */
export function putPattern(
  ctx: FlightContext, id: number, items: readonly BareItem[], mission: readonly PlanItem[] = ctx.plan.plan.value.items,
): Promise<void> {
  return items.length === 0
    ? append(ctx, items, 'plan.edit.survey')
    : put(ctx, withPattern(mission, id, items), 'plan.edit.survey')
}

/** What makes a survey's items of the polygon, of where home is and how fast the vehicle goes on. */
type Survey = (points: readonly Position[], flown: { home: Position | null, speedAfter: number }) => BareItem[]

/**
 * Makes a survey, in place of the one made before while that is in the mission.
 *
 * @param ctx the context
 * @param items what makes its items
 * @returns done
 */
function made(ctx: FlightContext, items: Survey): Promise<void> {
  const { patterns, areas } = ctx
  const home = ctx.vehicle.state.value.home ?? ctx.plan.home.value
  const { polygon: corners } = areas.areas.value
  const last = patterns.survey.value
  const id = [...patterns.made.value.keys()].find(one => one === last) ?? patterns.newId()
  patterns.survey.value = id
  patterns.keep(id, { kind: 'survey', polygon: corners, form: areas.survey.value })

  return putPattern(ctx, id, items(corners, { home, speedAfter: Number(speedOf(ctx.params.values.value, 'speed')) }))
}

/**
 * Makes a survey of the ground.
 *
 * @param ctx the context
 * @param args how
 * @param lines the lines' spacing and the pictures' distance
 * @param lines.spacing the spacing
 * @param lines.trigger the pictures' distance
 * @returns done
 */
function survey(ctx: FlightContext, args: Args, lines: { spacing: number, trigger: number }): Promise<void> {
  return made(ctx, (points, flown) => surveyItems(points, { ...args as unknown as SurveyPlan, ...lines, ...flown }))
}

/**
 * Puts the marked waypoints (every one when none is) at other altitudes.
 *
 * @param ctx the context
 * @param altitude the new altitude, by the old one
 */
function altitudes(ctx: FlightContext, altitude: (alt: number | null) => number): void {
  ctx.plan.changeEach(item => (placeOf(item) === null ? null : { alt: altitude(item.alt) }), 'plan.edit.altitudes')
}

/** What makes a command that asks. */
type Pair = (
  id: string, args: ArgsSchema, checks: Check[], run: (ctx: FlightContext, args: Args) => Promise<void> | void,
) => Command<FlightContext>

/**
 * Makes a command that asks.
 *
 * @param id its id
 * @param args what it asks
 * @param checks what has to hold
 * @param run what it does
 * @returns the command
 */
const pair: Pair = (id, args, checks, run) => ({
  id, labelKey: `cmd.${id}`, groupKey: GROUP, args, isEnabled: ctx => allOf(ctx, checks), run,
})

/**
 * Makes the polygon larger.
 *
 * @param ctx the context
 * @param by how far its edges move (m)
 */
function grow(ctx: FlightContext, by: number): void {
  const grown = grownPolygon(ctx.areas.areas.value.polygon, by)
  if (grown === null) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.nothingLeft' })
  } else {
    ctx.areas.change({ polygon: grown })
  }
}

/**
 * The commands that make missions of a pattern.
 *
 * @returns the commands
 */
function patternPairs(): Command<FlightContext>[] {
  const pictures: ArgSpec = { type: 'number', labelKey: 'cmd.survey.arg.pictures', min: 3, max: 360, integer: true }

  return [
    pair('mission.splineCircle', TOWER_ARGS, [centred], (ctx, args) => (
      append(ctx, splineCircle(centreOf(ctx)!, args as unknown as Tower), 'plan.edit.circle')
    )),
    pair('mission.circleSurvey', { ...TOWER_ARGS, pictures }, [centred], (ctx, args) => (
      append(ctx, circleSurvey(centreOf(ctx)!, args as unknown as Tower, Number(args.pictures)), 'plan.edit.circle')
    )),
    pair('survey.facade', FACADE_ARGS, [line], (ctx, args) => made(ctx, (points, flown) => (
      wallItems(points, { ...args as unknown as Wall, ...flown })
    ))),
    pair('mission.text', TEXT_ARGS, [centred], (ctx, args) => {
      const places = textPlaces(String(args.text), centreOf(ctx)!, Number(args.size), Number(args.angle))

      return append(ctx, waypointsAt(places, Number(args.altitude)), 'plan.edit.circle')
    }),
    pair('polygon.grow', { by: number('grow', -10_000, 10_000) }, [polygon], (ctx, args) => grow(ctx, Number(args.by))),
  ]
}

/**
 * The commands that ask for numbers.
 *
 * @returns the commands, to be registered as pairs
 */
export function surveyPairs(): Command<FlightContext>[] {
  return [
    pair('survey.grid', GRID_ARGS, [line], (ctx, args) => (
      survey(ctx, args, { spacing: Number(args.spacing), trigger: Number(args.trigger) })
    )),
    pair('survey.camera', CAMERA_ARGS, [line], (ctx, args) => {
      const [sensorWidth, sensorHeight, focal, overlap, sidelap] = ['sensorWidth', 'sensorHeight', 'focal', 'overlap', 'sidelap']
        .map(name => Number(args[name]))
      const camera = {
        sensorWidth: sensorWidth!, sensorHeight: sensorHeight!, focal: focal!, overlap: overlap!, sidelap: sidelap!,
      }

      return survey(ctx, args, cameraSpacing(camera, Number(args.altitude)))
    }),
    pair('mission.circle', CIRCLE_ARGS, [centred], (ctx, args) => {
      const [radius, points, start] = [Number(args.radius), Number(args.points), Number(args.start)]
      const places = circlePlaces(centreOf(ctx)!, { radius, points, start, clockwise: args.clockwise === true })

      return append(ctx, waypointsAt(places, Number(args.altitude)), 'plan.edit.circle')
    }),
    ...patternPairs(),
    pair('mission.raise', { by: number('by', -10_000, 10_000) }, [some], (ctx, args) => (
      altitudes(ctx, alt => Number(alt) + Number(args.by))
    )),
    pair('mission.altitudes', { altitude: number('altitude', 1, 10_000) }, [some], (ctx, args) => (
      altitudes(ctx, () => Number(args.altitude))
    )),
  ]
}

/**
 * Takes the polygon from a file: the one with the most corners.
 *
 * @param ctx the context
 */
async function importPolygon(ctx: FlightContext): Promise<void> {
  const { shapes } = await shapesOfFile(ctx)
  const closed = shapes.filter(shape => shape.closed)
  const [best] = (closed.length > 0 ? closed : shapes).toSorted((a, b) => b.points.length - a.points.length)
  if (best !== undefined) {
    ctx.patterns.newSurvey()
    ctx.areas.change({ polygon: best.points.map(({ lat, lon }) => ({ lat, lon })) })
    ctx.areas.layer.value = 'polygon'
    await ctx.go('plan')
  }
}

/**
 * The shapes of a file a route is made of: its lines, else its single points, else its polygons' edges.
 *
 * @param shapes the file's
 * @returns those
 */
function routeShapes(shapes: readonly Shape[]): Shape[] {
  const open = shapes.filter(shape => !shape.closed)
  const [points, lines] = [open.filter(shape => shape.loose), open.filter(shape => !shape.loose)]

  return [lines, points, [...shapes]].find(found => found.length > 0) ?? []
}

/**
 * Takes a route from a file, at the heights the file gives.
 *
 * @param ctx the context
 */
async function importRoute(ctx: FlightContext): Promise<void> {
  const { shapes } = await shapesOfFile(ctx)
  const { alt } = ctx.plan.plan.value.defaults
  const items = routeShapes(shapes).flatMap(({ points, absolute }) => waypointsAt(points, alt).map((item, i) => {
    const own = points[i]!.alt

    return own === undefined ? item : { ...item, alt: own, frame: absolute ? FRAME_ABSOLUTE : item.frame }
  }))
  if (items.length > 0) {
    await append(ctx, items, 'plan.edit.load')
  }
}

/**
 * Takes a survey from a file: its polygon, and how it is flown.
 *
 * @param ctx the context
 */
async function openSurvey(ctx: FlightContext): Promise<void> {
  const text = await ctx.files.open('.json')
  const read = text === null ? null : readSurveyFile(text)
  if (read !== null) {
    ctx.patterns.newSurvey()
    ctx.areas.change({ polygon: read.polygon })
    ctx.areas.survey.value = read.form
    ctx.areas.layer.value = 'polygon'
    await ctx.go('plan')
  } else if (text !== null) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noSurvey' })
  }
}

/**
 * The commands that ask for nothing.
 *
 * @returns the commands
 */
export function surveyCommands(): Command<FlightContext>[] {
  const plain = (id: string, checks: Check[], run: Command<FlightContext>['run']): Command<FlightContext> => ({
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: ctx => allOf(ctx, checks), run,
  })

  return [
    plain('mission.reverse', [some], ctx => ctx.plan.replace(ctx.plan.plan.value.items.toReversed(), 'plan.edit.reverse')),
    plain('mission.import', [], importRoute),
    plain('polygon.import', [], importPolygon),
    plain('survey.open', [], openSurvey),
    plain('survey.longest', [polygon], ctx => {
      const form = ctx.areas.survey.value ?? FIRST_FORM
      const angle = Math.round(longestSide(ctx.areas.areas.value.polygon))
      ctx.areas.survey.value = { ...form, numbers: { ...form.numbers, angle } }
    }),
    plain('survey.save', [line], ctx => ctx.files.save(
      'survey.json', surveyFile(ctx.areas.areas.value.polygon, ctx.areas.survey.value ?? FIRST_FORM),
    )),
    plain('polygon.save', [polygon], ctx => ctx.files.save('polygon.poly', formatPolygon(ctx.areas.areas.value.polygon))),
    plain('polygon.ofMission', [some], ctx => {
      ctx.patterns.newSurvey()
      ctx.areas.change({ polygon: ctx.plan.plan.value.items.map(placeOf).filter(place => place !== null) })
      ctx.areas.layer.value = 'polygon'
    }),
    plain('polygon.toFence', [polygon], ctx => {
      const { fences, polygon: points } = ctx.areas.areas.value
      ctx.areas.change({ fences: [...fences, { shape: 'polygon', kind: 'inclusion', points }] })
      ctx.areas.layer.value = 'fence'
    }),
  ]
}
