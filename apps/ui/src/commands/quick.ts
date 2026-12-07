// The Quick view's commands, Mission Planner's: choose the value a cell shows (there a double click), set how many columns and
// rows of cells there are ("Set View Count"), and put the layout back as it was at first.
import { type Args, type ArgsSchema, type Command, ENABLED, type Entry, disabled } from '@flight-deck/commands'
import { quickField } from '../flight/fields'
import { MAX_COLUMNS, MAX_ROWS } from '../flight/quick'
import type { FlightContext } from './context'
import { showPanel } from './view'

/** The group of the commands. */
const GROUP = 'cmd.group.view'

/** The argument that names a cell, from 0. */
const CELL_ARGS: ArgsSchema = { cell: { type: 'number', labelKey: 'cmd.quick.cellArg', integer: true, min: 0 } }

/** The arguments of `quick.size`. */
const SIZE_ARGS: ArgsSchema = {
  columns: { type: 'number', labelKey: 'cmd.quick.columnsArg', integer: true, min: 1, max: MAX_COLUMNS },
  rows: { type: 'number', labelKey: 'cmd.quick.rowsArg', integer: true, min: 1, max: MAX_ROWS },
}

/**
 * Whether there is a cell.
 *
 * @param ctx the context
 * @param args the arguments that name it
 * @returns true when there is
 */
const isCell = (ctx: FlightContext, args: Args): boolean => ctx.quick.cells.value[Number(args.cell)] !== undefined

/**
 * The palette's rows of `quick.choose`: one per cell.
 *
 * @param ctx the context
 * @returns the rows
 */
function chooseEntries(ctx: FlightContext): Entry[] {
  return ctx.quick.cells.value.map((field, cell) => ({
    id: 'quick.choose', args: { cell },
    label: ctx.say('cmd.quick.chooseOf', { value: ctx.say(field.labelKey, { number: field.number }) }),
  }))
}

/**
 * The Quick view's commands.
 *
 * @returns the commands (`quick.size` is to be registered as a pair)
 */
export function quickCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const choose: Command<FlightContext> = {
    id: 'quick.choose', labelKey: 'cmd.quick.choose', groupKey: GROUP, weight: 35, args: CELL_ARGS, entries: chooseEntries,
    isEnabled: (ctx, args) => (isCell(ctx, args) ? ENABLED : disabled('flight.reason.noCell')),
    run: (ctx, args) => {
      ctx.quick.choosing.value = Number(args.cell)

      return showPanel(ctx, 'quick')
    },
  }
  const set: Command<FlightContext> = {
    id: 'quick.set', labelKey: 'cmd.quick.set', groupKey: GROUP, listed: false,
    args: { ...CELL_ARGS, field: { type: 'string', labelKey: 'cmd.quick.fieldArg' } },
    isEnabled: (ctx, args) => (isCell(ctx, args) && quickField(args.field) ? ENABLED : disabled('flight.reason.noCell')),
    run: (ctx, args) => ctx.quick.set(Number(args.cell), String(args.field)),
  }
  const reset: Command<FlightContext> = {
    id: 'quick.reset', labelKey: 'cmd.quick.reset', groupKey: GROUP, icon: 'refresh', weight: 30,
    isEnabled: () => ENABLED, run: ctx => ctx.quick.reset(),
  }
  const size: Command<FlightContext> = {
    id: 'quick.size', labelKey: 'cmd.quick.size', buttonLabelKey: 'cmd.quick.sizeButton', groupKey: GROUP, icon: 'grid',
    weight: 35, args: SIZE_ARGS,
    isEnabled: () => ENABLED, run: (ctx, args) => ctx.quick.resize(Number(args.columns), Number(args.rows)),
  }

  return { commands: [choose, set, reset], pairs: [size] }
}
