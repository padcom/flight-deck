// The screens' commands, in Mission Planner's order: go to Flight Data, to the Flight Planner, to Setup (MP's Initial Setup), to
// Config (Config/Tuning); the current screen's is active, so a button bound to it is marked as the page shown. And `nav.page {
// page }`: go to a page of Setup or Config (config/pages.ts), one palette entry per page the vehicle is shown; a page it is not
// shown can't be gone to.
import { type ArgsSchema, type Command, ENABLED, type Entry, disabled } from '@flight-deck/commands'
import { PAGES, type VehicleFacts, isShown, pageById, titleKey, viewOf } from '../config/pages'
import type { Screen } from '../navigation'
import type { FlightContext } from './context'

/** The group of the screens' commands. */
const GROUP = 'cmd.group.nav'

/** The argument of `nav.page`: every page of both trees. */
export const PAGE_ARGS: ArgsSchema = {
  page: {
    type: 'enum',
    labelKey: 'cmd.nav.pageArg',
    options: PAGES.map(page => ({ value: page.id, labelKey: titleKey(page.id) })),
  },
}

/** The screens' keys (Mission Planner's). */
const KEYS: Partial<Record<Screen, string>> = { flight: 'F2', plan: 'F3', config: 'F4' }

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
    ...KEYS[screen] === undefined ? {} : { keys: [{ chord: KEYS[screen] }] },
    isActive: ctx => ctx.screen.value === screen,
    isEnabled: () => ENABLED,
    run: ctx => ctx.go(screen),
  }
}

/**
 * What the pages' conditions are asked of: the vehicle heard, and its parameters.
 *
 * @param ctx the context
 * @returns the facts
 */
export function vehicleFacts(ctx: FlightContext): VehicleFacts {
  return { type: ctx.vehicle.state.value.heartbeat?.type ?? null, has: name => ctx.params.has(name) }
}

/**
 * The palette's rows of `nav.page`: one per page the vehicle is shown, named with its screen.
 *
 * @param ctx the context
 * @returns the rows
 */
function pageEntries(ctx: FlightContext): Entry[] {
  const facts = vehicleFacts(ctx)

  return PAGES.filter(page => isShown(page, facts)).map(page => ({
    id: 'nav.page',
    args: { page: page.id },
    label: ctx.say('cmd.nav.pageOf', { screen: ctx.say(`cmd.nav.${viewOf(page.id)}`), page: ctx.say(titleKey(page.id)) }),
  }))
}

/**
 * The command that goes to a page.
 *
 * @returns the command
 */
function goToPage(): Command<FlightContext> {
  return {
    id: 'nav.page', labelKey: 'cmd.nav.page', groupKey: GROUP, weight: 75, args: PAGE_ARGS, entries: pageEntries,
    isEnabled: (ctx, args) => {
      const page = pageById(String(args.page))

      return page === undefined || isShown(page, vehicleFacts(ctx)) ? ENABLED : disabled('setup.reason.notShown')
    },
    run: (ctx, args) => ctx.go(viewOf(String(args.page)), String(args.page)),
  }
}

/**
 * The screens' commands.
 *
 * @returns the commands
 */
export function navCommands(): Command<FlightContext>[] {
  return [
    goTo('flight', 'cmd.nav.flight', 'navigation'),
    goTo('plan', 'cmd.nav.plan', 'route'),
    goTo('setup', 'cmd.nav.setup', 'wrench'),
    goTo('config', 'cmd.nav.config', 'sliders'),
    goTo('wizard', 'cmd.nav.wizard', 'check'),
    goTo('tools', 'cmd.nav.tools', 'wrench'),
    goTo('logs', 'cmd.nav.logs', 'activity'),
    goTo('help', 'cmd.nav.help', 'info'),
    goToPage(),
  ]
}
