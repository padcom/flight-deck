// The commands of the user's own checks before a flight.
import { type Args, type ArgsSchema, type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { PARAM } from '../flight/preflight'
import type { FlightContext } from './context'
import { FIELD_OPTIONS, SIDE_OPTIONS, sideOf } from './warnings'

/** The argument that names a check. */
const NAME_ARGS: ArgsSchema = { name: { type: 'string', labelKey: 'cmd.preflight.nameArg' } }

/**
 * Whether the user has a check.
 *
 * @param ctx the context
 * @param name its name
 * @returns the availability
 */
function known(ctx: FlightContext, name: unknown): Availability {
  return ctx.preflight.names.value.includes(String(name)) ? ENABLED : disabled('flight.reason.noCheck')
}

/**
 * A name without one.
 *
 * @param names the names
 * @param name the one left out
 * @returns the others
 */
const without = (names: readonly string[], name: unknown): string[] => names.filter(one => one !== name)

/** How a number is compared, and what with. */
const CONDITION_ARGS: ArgsSchema = {
  side: { type: 'enum', labelKey: 'cmd.preflight.sideArg', options: SIDE_OPTIONS },
  limit: { type: 'number', labelKey: 'cmd.warning.limitArg' },
}

/**
 * Adds a check of a number.
 *
 * @param field its name
 * @returns what runs
 */
const adds = (field: (args: Args) => string) => ({ preflight }: FlightContext, args: Args): void => {
  preflight.values.value = [...preflight.values.value, { field: field(args), side: sideOf(args.side), limit: Number(args.limit) }]
}

/**
 * The commands that add a check of a number.
 *
 * @returns the commands, to be registered as pairs
 */
export function preflightPairs(): Command<FlightContext>[] {
  const base = { groupKey: 'cmd.group.view', isEnabled: () => ENABLED }

  return [{
    ...base, id: 'preflight.addValue', labelKey: 'cmd.preflight.addValue', buttonLabelKey: 'cmd.preflight.addValueButton',
    args: { field: { type: 'enum', labelKey: 'cmd.warning.fieldArg', options: FIELD_OPTIONS }, ...CONDITION_ARGS },
    run: adds(args => String(args.field)),
  }, {
    ...base, id: 'preflight.addParam', labelKey: 'cmd.preflight.addParam', buttonLabelKey: 'cmd.preflight.addParamButton',
    args: { name: { type: 'string', labelKey: 'setup.battery.parameter' }, ...CONDITION_ARGS },
    run: adds(args => `${PARAM}${String(args.name).trim().toUpperCase()}`),
  }]
}

/** The command that takes one away. */
const REMOVE_VALUE: Command<FlightContext> = {
  id: 'preflight.removeValue', labelKey: 'cmd.preflight.remove', groupKey: 'cmd.group.view', listed: false,
  args: { index: { type: 'number', labelKey: 'cmd.warning.indexArg', integer: true, min: 0 } },
  isEnabled: ({ preflight }, args) => (Number(args.index) < preflight.values.value.length
    ? ENABLED
    : disabled('flight.reason.noCheck')),
  run: ({ preflight }, args) => {
    preflight.values.value = preflight.values.value.filter((_, i) => i !== args.index)
  },
}

/**
 * The commands of the checks.
 *
 * @returns the commands
 */
export function preflightCommands(): Command<FlightContext>[] {
  const base = { groupKey: 'cmd.group.view', listed: false, args: NAME_ARGS }

  return [REMOVE_VALUE, {
    ...base, id: 'preflight.add', labelKey: 'cmd.preflight.add', isEnabled: () => ENABLED,
    run: ({ preflight }, args) => {
      const name = String(args.name).trim()
      preflight.names.value = name === '' ? preflight.names.value : [...without(preflight.names.value, name), name]
    },
  }, {
    ...base, id: 'preflight.remove', labelKey: 'cmd.preflight.remove', isEnabled: (ctx, args) => known(ctx, args.name),
    run: ({ preflight }, args) => {
      preflight.names.value = without(preflight.names.value, args.name)
      preflight.ticked.value = without(preflight.ticked.value, args.name)
    },
  }, {
    ...base, id: 'preflight.tick', labelKey: 'cmd.preflight.tick', isEnabled: (ctx, args) => known(ctx, args.name),
    args: { ...NAME_ARGS, on: { type: 'boolean', labelKey: 'cmd.act.on' } },
    run: ({ preflight }, args) => {
      preflight.ticked.value = [...without(preflight.ticked.value, args.name), ...args.on === true ? [String(args.name)] : []]
    },
  }, {
    id: 'preflight.untick', labelKey: 'cmd.preflight.untick', groupKey: 'cmd.group.view', weight: 20, isEnabled: () => ENABLED,
    run: ({ preflight }) => {
      preflight.ticked.value = []
    },
  }]
}
