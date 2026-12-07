// The parameters' commands: download them all from the vehicle, write every draft (each read back; Mod+Enter, ⌘↩ on macOS, in the
// parameter list, which first settles what is typed in its value field). Through the parameter store,
// which asks the backend; why a write was refused is said by its field.
import { type ArgSpec, type Args, type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { ENABLES } from '../backend/params'
import { moved, PRIORITIES, priorityRows } from '../config/compassPriority'
import { rescaled } from '../config/battery'
import { initialTune } from '../config/initialTune'
import { type Check, type FlightContext, allOf, linked, report } from './context'
import { PARAMS_SCOPE } from './paramList'

/** The group of the parameters' commands. */
const GROUP = 'cmd.group.params'

/**
 * Whether the list is not being downloaded now.
 *
 * @param ctx the context
 * @returns the availability
 */
function notDownloading(ctx: FlightContext): Availability {
  return ctx.params.state.value.kind === 'downloading' ? disabled('setup.reason.downloading') : ENABLED
}

/**
 * Whether there are drafts to write.
 *
 * @param ctx the context
 * @returns the availability
 */
function drafts(ctx: FlightContext): Availability {
  const typing = ctx.paramList.panes.value?.typing() === true

  return typing || ctx.params.drafted().length > 0 ? ENABLED : disabled('setup.reason.noDrafts')
}

/**
 * A number the initial tune is worked out from.
 *
 * @param name which
 * @param min the least
 * @param max the most
 * @returns the argument
 */
function tuneArg(name: string, min: number, max: number): ArgSpec {
  return { type: 'number', labelKey: `setup.tune.${name}`, min, max }
}

/**
 * Makes drafts of the parameters to start tuning from, of those that change.
 *
 * @param ctx the context
 * @param args what they are worked out from
 */
function draftTune(ctx: FlightContext, args: Args): void {
  const number = (name: string): number => Number(args[name])
  const input = {
    prop: number('prop'), cells: number('cells'), full: number('full'), empty: number('empty'), flame: args.flame === true,
    safety: args.safety === true,
  }

  for (const [name, value] of initialTune(input, n => ctx.params.has(n))) {
    if (ctx.params.facts(name).vehicle !== Math.fround(value)) {
      ctx.params.draft(name, value)
    }
  }
}

/**
 * The command that works out the parameters to start tuning from.
 *
 * @returns the command
 */
function tuneCommand(): Command<FlightContext> {
  return {
    id: 'params.initialTune', labelKey: 'cmd.params.initialTune', buttonLabelKey: 'cmd.params.initialTuneButton',
    groupKey: GROUP, weight: 20, listed: false,
    args: {
      prop: tuneArg('prop', 1, 80), cells: tuneArg('cells', 1, 30), full: tuneArg('full', 2, 5), empty: tuneArg('empty', 1.5, 4),
      flame: { type: 'boolean', labelKey: 'setup.tune.flame' }, safety: { type: 'boolean', labelKey: 'setup.tune.safety' },
    },
    isEnabled: ctx => allOf(ctx, [linked, notDownloading]),
    run: draftTune,
  }
}

/**
 * Makes a draft of the scale that has a battery say what is measured on it.
 *
 * @param ctx the context
 * @param args the scale's parameter, what the vehicle says and what is measured
 */
function draftScale(ctx: FlightContext, args: Args): void {
  const name = String(args.name)
  const scale = rescaled(ctx.params.facts(name).vehicle ?? 0, Number(args.said), Number(args.measured))
  if (scale === null) {
    report(ctx, { ok: false, reasonKey: 'setup.battery.cannot' })
  } else {
    ctx.params.draft(name, scale)
  }
}

/**
 * The command that calibrates a battery monitor.
 *
 * @returns the command
 */
function scaleCommand(): Command<FlightContext> {
  return {
    id: 'params.batteryScale', labelKey: 'cmd.params.batteryScale', buttonLabelKey: 'cmd.params.batteryScaleButton',
    groupKey: GROUP, weight: 20, listed: false,
    args: {
      name: { type: 'string', labelKey: 'setup.battery.parameter' },
      said: { type: 'number', labelKey: 'setup.battery.said', min: 0 },
      measured: { type: 'number', labelKey: 'setup.battery.measuredLabel', min: 0 },
    },
    isEnabled: ctx => allOf(ctx, [linked, notDownloading]),
    run: draftScale,
  }
}

/**
 * Says that the vehicle has to be rebooted for what was written.
 *
 * @param ctx the context
 * @param names what was written
 */
function tellReboot(ctx: FlightContext, names: readonly string[]): void {
  const waiting = names.filter(name => ctx.params.meta(name)?.rebootRequired === true)
  if (waiting.length > 0) {
    const text = ctx.say('setup.rebootNeeded', { names: waiting.join(', ') })
    ctx.toasts.push({ id: 'params.reboot', severity: 'warning', text })
  }
}

/**
 * Writes every draft; then says when the vehicle has to be rebooted for them, and asks for the parameters again when one that
 * switches others on was written.
 *
 * @param ctx the context
 */
async function writeAll(ctx: FlightContext): Promise<void> {
  const names = ctx.params.drafted()
  const off = new Set(names.filter(name => ENABLES.test(name) && ctx.params.facts(name).vehicle === 0))
  await ctx.params.writeAll()
  const written = names.filter(name => ctx.params.facts(name).write === 'verified')
  tellReboot(ctx, written)

  if (written.some(name => off.has(name) && ctx.params.facts(name).vehicle !== 0)) {
    await ctx.params.download()
  }
}

/**
 * The command that moves a compass in the order they are used in.
 *
 * @returns the command
 */
function compassCommand(): Command<FlightContext> {
  return {
    id: 'compass.place', labelKey: 'cmd.compass.place', groupKey: GROUP, listed: false,
    args: {
      id: { type: 'number', labelKey: 'cmd.compass.idArg', integer: true },
      to: { type: 'number', labelKey: 'cmd.compass.toArg', integer: true, min: -1, max: 2 },
    },
    isEnabled: ctx => allOf(ctx, [linked, notDownloading]),
    run: (ctx, args) => {
      const { rows, placed } = priorityRows(name => ctx.params.facts(name).draft ?? ctx.params.facts(name).vehicle)
      const ids = moved(rows.slice(0, placed).map(({ id }) => id), Number(args.id), Number(args.to))
      PRIORITIES.forEach((name, i) => ctx.params.draft(name, ids[i]!))
    },
  }
}

/** The pressure on the ground. */
const GROUND = 'BARO1_GND_PRESS'

/** How much the pressure changes in a metre, near the ground (Pa), as Mission Planner has it. */
const PASCALS = 11.1

/**
 * Has the barometer take another pressure for the ground's.
 *
 * @param ctx the context
 * @param change the pressure (Pa), of the one there is
 */
async function setGround(ctx: FlightContext, change: (now: number) => number): Promise<void> {
  const now = ctx.params.facts(GROUND).vehicle ?? 0
  ctx.params.draft(GROUND, change(now))
  await ctx.params.write(GROUND)
  const rejection = ctx.params.rejection(GROUND)
  if (rejection !== undefined) {
    report(ctx, { ok: false, reasonKey: rejection.key, reasonParams: rejection.params })
  }
}

/**
 * The commands of the barometer that ask for a number.
 *
 * @returns the commands, to be registered as pairs
 */
export function baroPairs(): Command<FlightContext>[] {
  const known: Check = ctx => (ctx.params.has(GROUND) ? ENABLED : disabled('params.reason.noParams'))
  const base = (id: string) => ({
    id, labelKey: `cmd.${id}`, groupKey: 'cmd.group.vehicle', dangerous: true,
    confirmation: () => ({ titleKey: `cmd.${id}Title`, bodyKey: 'cmd.vehicle.baroBody' }),
    isEnabled: (ctx: FlightContext) => allOf(ctx, [linked, known]),
  })

  return [{
    ...base('vehicle.qnh'), args: { pressure: { type: 'number', labelKey: 'cmd.act.qnh', min: 850, max: 1090, unit: 'hPa' } },
    run: (ctx, args) => setGround(ctx, () => Number(args.pressure) * 100),
  }, {
    ...base('vehicle.baroHeight'),
    args: { metres: { type: 'number', labelKey: 'cmd.act.metres', min: -500, max: 500, unit: 'm' } },
    run: (ctx, args) => setGround(ctx, now => now + Number(args.metres) * PASCALS),
  }]
}

/**
 * The command that reads some parameters again.
 *
 * @returns the command
 */
function refreshCommand(): Command<FlightContext> {
  return {
    id: 'params.refresh', labelKey: 'cmd.params.refresh', buttonLabelKey: 'cmd.params.refreshButton', groupKey: GROUP,
    listed: false, args: { names: { type: 'string', labelKey: 'cmd.params.nameArg' } },
    isEnabled: ctx => allOf(ctx, [linked, notDownloading]),
    run: async (ctx, args) => {
      const names = String(args.names).split(',')
      if (await ctx.params.refresh(names) < names.length) {
        report(ctx, { ok: false, reasonKey: 'setup.reason.notRead' })
      }
    },
  }
}

/**
 * The commands of single pages.
 *
 * @returns the commands
 */
function pageCommands(): Command<FlightContext>[] {
  return [refreshCommand(), tuneCommand(), scaleCommand(), compassCommand()]
}

/**
 * The parameters' commands.
 *
 * @returns the commands
 */
export function paramCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'params.download', keys: [{ chord: 'F5' }],
      labelKey: 'cmd.params.download', buttonLabelKey: 'cmd.params.downloadButton',
      groupKey: GROUP,
      icon: 'download',
      weight: 70,
      isEnabled: ctx => allOf(ctx, [linked, notDownloading]),
      run: ctx => ctx.params.download(),
    },
    {
      id: 'params.write',
      labelKey: 'cmd.params.write',
      buttonLabelKey: 'cmd.params.writeButton',
      groupKey: GROUP,
      icon: 'save',
      weight: 70,
      keys: [{ chord: 'Mod+Enter', scope: PARAMS_SCOPE }],
      isEnabled: ctx => allOf(ctx, [linked, drafts]),
      run: ctx => {
        // What is typed in the parameter list's value field is a draft first, as leaving the field would make it.
        ctx.paramList.panes.value?.settle()

        return writeAll(ctx)
      },
    },
    ...pageCommands(),
  ]
}
