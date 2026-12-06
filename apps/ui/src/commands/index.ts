// The catalogue of the app's commands (docs/ELECTRON-UI.md, "Commands"): every user action, one file per area, registered in
// one registry. The real command of a pair is registered with its asking command (`<id>.ask`), which opens its dialog.
import type { Args, Command, CommandRegistry } from '@flight-deck/commands'
import type { PaletteToggle } from '@flight-deck/ui-commands'
import { appCommands } from './app'
import type { FlightContext } from './context'
import { CONNECT_DEFAULTS, linkCommands } from './link'
import { navCommands } from './nav'
import { paramCommands } from './params'
import { TAKEOFF_DEFAULT, vehicleCommands } from './vehicle'

export type { FlightContext, Screen } from './context'

/**
 * Registers every command of the app.
 *
 * @param registry the registry
 * @param palette the palette's state (its command shows and hides it)
 * @returns the function that takes them all out again
 */
export function registerCatalogue(registry: CommandRegistry<FlightContext>, palette: PaletteToggle): () => void {
  const link = linkCommands()
  const vehicle = vehicleCommands()
  const off = [
    ...[...appCommands(palette), ...navCommands(), ...link.commands, ...vehicle.commands, ...paramCommands()]
      .map(command => registry.register(command)),
    ...[...link.pairs, ...vehicle.pairs].map(command => registry.registerPair(command)),
  ]

  return () => off.forEach(f => f())
}

/** The values an asking dialog starts from the first time, by command. */
const DEFAULTS: Readonly<Record<string, Args>> = {
  'link.connect': CONNECT_DEFAULTS,
  'vehicle.takeoff': { altitude: TAKEOFF_DEFAULT },
}

/**
 * The values an asking dialog starts from: the ones used last time, over the defaults.
 *
 * @param command the real command
 * @param last the values used last time
 * @returns the values
 */
export function prefillOf(command: Command<FlightContext>, last: Args): Args {
  return { ...DEFAULTS[command.id], ...last }
}
