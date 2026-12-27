// The command that downloads ArduPilot's parameter definitions of a vehicle and a version, to have them without internet.
import type { DefinitionsVehicle } from '@flight-deck/contract'
import { type Args, type ArgsSchema, type Command, ENABLED } from '@flight-deck/commands'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { type FlightContext, report } from './context'

/** The kinds of vehicle whose released versions have definitions of their own. */
const VERSIONED: readonly DefinitionsVehicle[] = ['copter', 'plane', 'rover', 'sub', 'tracker']

/** The kinds of vehicle there are definitions for. */
const VEHICLES: readonly DefinitionsVehicle[] = [...VERSIONED, 'blimp']

/** The latest definitions, instead of a version's. */
const LATEST = 'latest'

/** What the dialog starts from the first time: the latest, which serve any version whose own are not there. */
export const DEFINITION_DEFAULTS: Args = {
  vehicle: 'copter', ...Object.fromEntries(VERSIONED.map(vehicle => [vehicle, LATEST])),
}

/** The vehicle, and the version of each kind: another kind has other versions. */
const DEFINITION_ARGS: ArgsSchema = {
  vehicle: {
    type: 'enum', labelKey: 'cmd.definitions.vehicleArg',
    options: VEHICLES.map(value => ({ value, labelKey: `definitions.vehicle.${value}` })),
  },
  ...Object.fromEntries(VERSIONED.map(vehicle => [vehicle, {
    type: 'string', labelKey: 'cmd.definitions.versionArg', pattern: String.raw`^(?:latest|\d{1,3}\.\d{1,3}\.\d{1,3})$`,
    optional: true,
    when: { arg: 'vehicle', is: [vehicle] },
  }])),
}

/**
 * What the dialog offers: the latest, and each version the server has.
 *
 * @param ctx the context
 * @returns the choices by argument
 */
export async function definitionChoices(ctx: FlightContext): Promise<ArgChoices> {
  const versions = await ctx.tools.definitions.versions().catch(() => ({}) as Partial<Record<DefinitionsVehicle, string[]>>)
  const latest = { value: LATEST, label: ctx.say('definitions.latest') }

  return Object.fromEntries(VERSIONED.map(vehicle => [
    vehicle, [latest, ...(versions[vehicle] ?? []).map(version => ({ value: version, label: version }))],
  ]))
}

/**
 * Downloads the definitions, and has those of the connected vehicle read when it had none.
 *
 * @param ctx the context
 * @param args the vehicle and the version
 * @returns how it ended
 */
async function download(ctx: FlightContext, args: Args): Promise<unknown> {
  const vehicle = args.vehicle as DefinitionsVehicle
  const version = String(args[vehicle] ?? LATEST)
  ctx.toasts.push({ id: 'definitions', severity: 'info', text: ctx.say('definitions.loading') })
  const outcome = report(ctx, await ctx.tools.definitions.download(vehicle, version === LATEST ? null : version))

  if (outcome.ok) {
    ctx.toasts.push({ id: 'definitions', severity: 'success', text: ctx.say('definitions.done') })
    await ctx.params.describe()
  }

  return outcome
}

/** The command, to be registered as a pair. */
export const DOWNLOAD_DEFINITIONS: Command<FlightContext> = {
  id: 'definitions.download', labelKey: 'cmd.definitions.download', buttonLabelKey: 'cmd.definitions.downloadButton',
  helpKey: 'cmd.definitions.help', groupKey: 'cmd.group.params', weight: 30, args: DEFINITION_ARGS,
  isEnabled: () => ENABLED, run: download,
}
