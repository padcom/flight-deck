// The commands of the user's own checks before a flight.
import { type ArgsSchema, type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { FlightContext } from './context'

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

/**
 * The commands of the checks.
 *
 * @returns the commands
 */
export function preflightCommands(): Command<FlightContext>[] {
  const base = { groupKey: 'cmd.group.view', listed: false, args: NAME_ARGS }

  return [{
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
