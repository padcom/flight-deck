// The parameters' commands: download them all from the vehicle, write every draft (each read back; Mod+Enter, ⌘↩ on macOS, in the
// parameter list, which first settles what is typed in its value field). Through the parameter store,
// which asks the backend; why a write was refused is said by its field.
import { type ArgSpec, type Args, type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { rescaled } from '../config/battery'
import { initialTune } from '../config/initialTune'
import { type FlightContext, allOf, linked, report } from './context'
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
 * The parameters' commands.
 *
 * @returns the commands
 */
export function paramCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'params.download',
      labelKey: 'cmd.params.download',
      buttonLabelKey: 'cmd.params.downloadButton',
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

        return ctx.params.writeAll()
      },
    },
    tuneCommand(),
    scaleCommand(),
  ]
}
