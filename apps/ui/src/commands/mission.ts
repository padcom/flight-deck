// The Flight Planner's commands: read the vehicle's mission and write it, open and save a waypoint file, and edit the mission.
// Every edit is taken back by Undo, a read and an opened file included, so none of them asks; a write while the motors are armed
// does, since the vehicle may be flying the mission it replaces.
import {
  type Args, type ArgsSchema, type Availability, type Command, type Confirmation, ENABLED, disabled,
} from '@flight-deck/commands'
import {
  type PlanItem, WaypointFileError, definitionOf, formatPlace, formatWaypoints, fromWire, parseWaypoints, readPlace, toWire,
} from '@flight-deck/mission'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/** The group of the mission's commands. */
const GROUP = 'cmd.group.mission'

/** The scope of the keys that work while the Flight Planner is shown. */
export const PLAN_SCOPE = 'plan'

/** The waypoint files offered when one is opened. */
const ACCEPT = '.waypoints,.txt'

/** MAV_CMD_NAV_WAYPOINT. */
const WAYPOINT = 16

/**
 * A check of a condition.
 *
 * @param holds the condition
 * @param reasonKey why not, when it does not hold
 * @returns the check
 */
function need(holds: (ctx: FlightContext) => boolean, reasonKey: string): Check {
  return ctx => (holds(ctx) ? ENABLED : disabled(reasonKey))
}

const shown = need(ctx => ctx.screen.value === 'plan', 'plan.reason.notShown')
const idle = need(ctx => ctx.mission.progress.value === null, 'mission.busy')
const some = need(ctx => ctx.plan.plan.value.items.length > 0, 'plan.reason.empty')
const sound = need(ctx => ctx.plan.problems.value.every(problem => problem.level !== 'error'), 'plan.reason.errors')
const marked = need(ctx => ctx.plan.marked.value.size > 0, 'plan.reason.noneMarked')
const chosen = need(ctx => ctx.plan.selected.value !== null || ctx.plan.marked.value.size > 0, 'plan.reason.noItemSelected')
const room = need(ctx => !ctx.plan.full.value, 'plan.reason.planFull')

/**
 * The selected item.
 *
 * @param ctx the context
 * @returns the item, or undefined
 */
function selectedItem(ctx: FlightContext): PlanItem | undefined {
  return ctx.plan.plan.value.items.find(({ id }) => id === ctx.plan.selected.value)
}

const placeable = need(ctx => {
  const item = selectedItem(ctx)

  return item !== undefined && definitionOf(item.command).place !== 'none'
}, 'plan.reason.noItemSelected')

/**
 * Where the selected item is, as the user writes places.
 *
 * @param ctx the context
 * @returns the argument of the command that changes it
 */
export function placeNow(ctx: FlightContext): Args {
  const item = { lat: null, lon: null, ...selectedItem(ctx) }
  const set = item.lat !== null && item.lon !== null

  return { place: set ? formatPlace({ lat: item.lat!, lon: item.lon! }, ctx.preferences.settings.coordinates.value) : '' }
}

/** What a command of the mission has of its own. */
type Own = Omit<Command<FlightContext>, 'id' | 'labelKey' | 'groupKey' | 'isEnabled'>

/**
 * A command of the mission.
 *
 * @param name its name: `mission.<name>` is its id, `cmd.mission.<name>` its label
 * @param checks what must hold for it to run
 * @param own the rest
 * @returns the command
 */
function command(name: string, checks: readonly Check[], own: Own): Command<FlightContext> {
  return {
    id: `mission.${name}`, labelKey: `cmd.mission.${name}`, groupKey: GROUP, weight: 40, ...own,
    isEnabled: (ctx): Availability => allOf(ctx, checks),
  }
}

/**
 * Tells the user something that went well.
 *
 * @param ctx the context
 * @param key the message
 * @param count how many items
 */
function tell(ctx: FlightContext, key: string, count: number): void {
  ctx.toasts.push({ id: key, severity: 'success', text: ctx.say(key, { count }) })
}

/**
 * Reads the vehicle's mission into the planner.
 *
 * @param ctx the context
 */
async function read(ctx: FlightContext): Promise<void> {
  const outcome = await ctx.mission.read()
  if (!outcome.ok) {
    report(ctx, outcome)

    return
  }
  ctx.plan.replace(outcome.items.map(fromWire), 'plan.edit.read')
  ctx.areas.layer.value = 'mission'
  await ctx.go('plan')
  tell(ctx, 'mission.readDone', outcome.items.length)
}

/**
 * Writes the planner's mission to the vehicle.
 *
 * @param ctx the context
 */
async function write(ctx: FlightContext): Promise<void> {
  const items = ctx.plan.plan.value.items.map(toWire)
  if (report(ctx, await ctx.mission.write(items)).ok) {
    tell(ctx, 'mission.writeDone', items.length)
  }
}

/**
 * What to ask before a write: nothing, unless the motors are armed.
 *
 * @param ctx the context
 * @returns the question, or null
 */
function writeQuestion(ctx: FlightContext): Confirmation | null {
  return isArmed(ctx) ? { titleKey: 'mission.confirm.title', bodyKey: 'mission.confirm.body', hold: true } : null
}

/**
 * Puts a waypoint file's mission in the planner, or tells the user what is wrong with the file.
 *
 * @param ctx the context
 * @param text the file's text
 */
async function load(ctx: FlightContext, text: string): Promise<void> {
  try {
    const items = parseWaypoints(text)
    ctx.plan.replace(items, 'plan.edit.load')
    ctx.areas.layer.value = 'mission'
    await ctx.go('plan')
    tell(ctx, 'mission.loadDone', items.length)
  } catch (error) {
    if (!(error instanceof WaypointFileError)) {
      throw error
    }
    const why = error.line === null ? ctx.say('mission.notAFile') : ctx.say('mission.badLine', { line: error.line })
    ctx.toasts.push({ id: 'mission.load', severity: 'error', text: why })
  }
}

/**
 * Saves the planner's mission as a waypoint file.
 *
 * @param ctx the context
 * @param now when
 */
function save(ctx: FlightContext, now = new Date()): void {
  const home = ctx.vehicle.state.value.home ?? ctx.plan.home.value
  const at = home === null ? null : { lat: home.lat, lon: home.lon, alt: home.alt }
  ctx.files.save(`mission-${now.toISOString().slice(0, 10)}.waypoints`, formatWaypoints(ctx.plan.plan.value.items, at))
}

/**
 * The commands that bring a mission in and take it out.
 *
 * @returns the commands
 */
function transferCommands(): Command<FlightContext>[] {
  return [
    command('read', [linked, idle], { icon: 'download', weight: 60, run: read }),
    command('write', [linked, idle, some, sound], {
      icon: 'upload', weight: 65, dangerous: true, confirmation: writeQuestion, run: write,
    }),
    command('clearVehicle', [linked, idle], {
      dangerous: true,
      confirmation: ctx => ({
        titleKey: 'mission.confirm.clearTitle', bodyKey: 'mission.confirm.clearBody', hold: isArmed(ctx),
      }),
      run: async ctx => {
        if (report(ctx, await ctx.mission.write([])).ok) {
          ctx.toasts.push({ id: 'mission.cleared', severity: 'success', text: ctx.say('mission.cleared') })
        }
      },
    }),
    command('load', [], {
      icon: 'folder', weight: 50,
      run: async ctx => {
        const text = await ctx.files.open(ACCEPT)
        if (text !== null) {
          await load(ctx, text)
        }
      },
    }),
    command('save', [some], { icon: 'save', weight: 50, run: ctx => save(ctx) }),
  ]
}

/**
 * What Undo is for: the mission, or the areas while a layer of theirs is edited.
 *
 * @param ctx the context
 * @returns what has the history
 */
function edited(ctx: FlightContext): Pick<FlightContext['plan'], 'undo' | 'redo' | 'canUndo' | 'canRedo'> {
  return ctx.areas.layer.value === 'mission' ? ctx.plan : ctx.areas
}

/**
 * The command that adds an item where the map is pressed.
 *
 * @returns the command
 */
function addHere(): Command<FlightContext> {
  const layered = need(ctx => ctx.areas.layer.value === 'mission', 'plan.reason.otherLayer')

  return command('addHere', [shown, room, layered, need(ctx => ctx.pressed.value !== null, 'plan.reason.notPressed')], {
    listed: false, args: { command: { type: 'number', labelKey: 'cmd.mission.numberArg', min: 1, max: 65535, integer: true } },
    run: (ctx, args) => {
      const { lat, lon } = ctx.pressed.value!
      ctx.plan.addCommandAt(Number(args.command), lat, lon)
    },
  })
}

/**
 * The commands that edit the mission.
 *
 * @returns the commands
 */
function editCommands(): Command<FlightContext>[] {
  return [
    command('add', [shown, room], { icon: 'plus', run: ctx => ctx.plan.add(WAYPOINT) }),
    command('addOnMap', [shown, need(ctx => ctx.plan.adding.value || !ctx.plan.full.value, 'plan.reason.planFull')], {
      icon: 'route',
      run: ctx => {
        ctx.plan.adding.value = !ctx.plan.adding.value
      },
    }),
    addHere(),
    command('duplicate', [shown, chosen, room], { run: ctx => ctx.plan.duplicate() }),
    command('delete', [shown, chosen], { icon: 'trash', run: ctx => ctx.plan.remove() }),
    command('moveUp', [shown, chosen, need(ctx => ctx.plan.canMove(-1), 'plan.reason.cannotMove')], {
      icon: 'chevron-up', run: ctx => ctx.plan.move(-1),
    }),
    command('moveDown', [shown, chosen, need(ctx => ctx.plan.canMove(1), 'plan.reason.cannotMove')], {
      icon: 'chevron-down', run: ctx => ctx.plan.move(1),
    }),
    command('clear', [shown, some], { run: ctx => ctx.plan.replace([], 'plan.edit.clear') }),
    command('undo', [shown, need(ctx => edited(ctx).canUndo.value, 'plan.reason.nothingToUndo')], {
      keys: [{ chord: 'Mod+Z', scope: PLAN_SCOPE }], run: ctx => edited(ctx).undo(),
    }),
    command('redo', [shown, need(ctx => edited(ctx).canRedo.value, 'plan.reason.nothingToRedo')], {
      keys: [{ chord: 'Mod+Shift+Z', scope: PLAN_SCOPE }], run: ctx => edited(ctx).redo(),
    }),
  ]
}

/**
 * The commands that mark items, and the one that changes a radius of the vehicle's.
 *
 * @returns the commands
 */
function moreCommands(): Command<FlightContext>[] {
  const radius: ArgsSchema = {
    name: { type: 'string', labelKey: 'cmd.mission.radius' }, value: { type: 'number', labelKey: 'cmd.mission.radius' },
  }

  return [
    command('markAll', [shown, some], { run: ctx => ctx.plan.mark(ctx.plan.plan.value.items.map(({ id }) => id)) }),
    command('markNone', [shown, marked], { run: ctx => ctx.plan.mark([]) }),
    command('radius', [linked], {
      listed: false, args: radius,
      run: async (ctx, args) => {
        ctx.params.draft(String(args.name), Number(args.value))
        await ctx.params.write(String(args.name))
      },
    }),
  ]
}

/**
 * The mission's commands.
 *
 * @returns the commands
 */
export function missionCommands(): Command<FlightContext>[] {
  return [...transferCommands(), ...editCommands(), ...moreCommands()]
}

/**
 * The Flight Planner's commands that ask for something.
 *
 * @returns the commands, to be registered as pairs
 */
export function missionPairs(): Command<FlightContext>[] {
  return [
    command('addNumber', [shown, room], {
      args: { command: { type: 'number', labelKey: 'cmd.mission.numberArg', min: 1, max: 65535, integer: true } },
      run: (ctx, args) => ctx.plan.add(Number(args.command)),
    }),
    command('coordinates', [shown, placeable], {
      args: { place: { type: 'string', labelKey: 'cmd.mission.placeArg' } },
      run: (ctx, args) => {
        const at = readPlace(String(args.place))
        if (at === null) {
          report(ctx, { ok: false, reasonKey: 'plan.reason.notAPlace' })
        } else {
          ctx.plan.placeItem(ctx.plan.selected.value!, at.lat, at.lon, false)
        }
      },
    }),
  ]
}
