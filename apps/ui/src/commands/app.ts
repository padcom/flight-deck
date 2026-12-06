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
 * @returns the commands
 */
export function appCommands(palette: PaletteToggle): Command<FlightContext>[] {
  return [{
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
