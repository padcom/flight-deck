// The screens' commands: go to Flight Data, go to Setup (Mission Planner's Config/Setup pages). The current screen's is active,
// so a button bound to it is marked as the page shown.
import { type Command, ENABLED } from '@flight-deck/commands'
import type { FlightContext, Screen } from './context'

/** The group of the screens' commands. */
const GROUP = 'cmd.group.nav'

/**
 * The command that goes to a screen.
 *
 * @param screen the screen
 * @param labelKey its label's message
 * @param icon its icon
 * @returns the command
 */
function goTo(screen: Screen, labelKey: string, icon: string): Command<FlightContext> {
  return {
    id: `nav.${screen}`,
    labelKey,
    groupKey: GROUP,
    icon,
    weight: 80,
    isActive: ctx => ctx.screen.value === screen,
    isEnabled: () => ENABLED,
    run: ctx => {
      ctx.screen.value = screen
    },
  }
}

/**
 * The screens' commands.
 *
 * @returns the commands
 */
export function navCommands(): Command<FlightContext>[] {
  return [goTo('flight', 'cmd.nav.flight', 'navigation'), goTo('config', 'cmd.nav.config', 'sliders')]
}
