// The application's own commands: the palette (Ctrl+K and the button in the connection bar).
import { type Command, ENABLED } from '@flight-deck/commands'
import { type PaletteToggle, toggleUnlessCovered } from '@flight-deck/ui-commands'
import type { FlightContext } from './context'

/** The group of the application's commands. */
const GROUP = 'cmd.group.app'

/**
 * The application's commands.
 *
 * @param palette the palette's state
 * @param invoke runs a command
 * @returns the commands
 */
export function appCommands(
  palette: PaletteToggle, invoke: (id: string) => Promise<unknown>,
): Command<FlightContext>[] {
  return [{
    id: 'link.toggle', labelKey: 'cmd.link.toggle', groupKey: 'cmd.group.link', icon: 'connect', listed: false,
    keys: [{ chord: 'F12' }], isEnabled: () => ENABLED,
    run: ctx => invoke(['disconnected', 'failed'].includes(ctx.vehicle.link.value.kind) ? 'link.connect.ask' : 'link.disconnect'),
  }, {
    id: 'app.palette',
    labelKey: 'cmd.app.palette',
    buttonLabelKey: 'cmd.app.paletteButton',
    groupKey: GROUP,
    icon: 'search',
    listed: false,
    keys: [{ chord: 'Ctrl+K' }],
    isEnabled: () => ENABLED,
    run: () => toggleUnlessCovered(palette),
  }]
}
