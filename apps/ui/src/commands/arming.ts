// The commands of the arming helper: show why the vehicle does not arm, go to the page that puts a reason right, and
// be done with it.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { isShown, pageById, viewOf } from '../config/pages'
import type { FlightContext } from './context'
import { PAGE_ARGS, vehicleFacts } from './nav'
import { showPanel } from './view'

/** The group of the commands. */
const GROUP = 'cmd.group.vehicle'

/**
 * Shows why the vehicle does not arm.
 *
 * @param ctx the context
 * @returns done
 */
export function showArming(ctx: FlightContext): Promise<void> {
  ctx.arming.followed.value = null

  return showPanel(ctx, 'arming')
}

/**
 * The page that the vehicle is shown of a page and the one it has in its place (older firmware's, or without the parameters).
 *
 * @param ctx the context
 * @param id the page
 * @returns the page shown, if one is
 */
function shownPage(ctx: FlightContext, id: string): string | undefined {
  return [id, `${id}-legacy`].find(one => {
    const page = pageById(one)

    return page !== undefined && isShown(page, vehicleFacts(ctx))
  })
}

/**
 * The command that goes to the page that puts a reason right.
 *
 * @returns the command
 */
function fix(): Command<FlightContext> {
  return {
    id: 'arming.fix', labelKey: 'cmd.nav.page', groupKey: GROUP, listed: false,
    args: { ...PAGE_ARGS, reason: { type: 'string', labelKey: 'cmd.arming.reason' } },
    isEnabled: (ctx, args) => {
      const { page } = args

      return page === undefined || shownPage(ctx, String(page)) !== undefined ? ENABLED : disabled('setup.reason.notShown')
    },
    run: async (ctx, args) => {
      ctx.arming.followed.value = String(args.reason)
      const page = shownPage(ctx, String(args.page))!
      await ctx.go(viewOf(page), page)
    },
  }
}

/**
 * The commands of the arming helper.
 *
 * @returns the commands
 */
export function helperCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'arming.show', labelKey: 'cmd.arming.show', groupKey: GROUP, weight: 60, isEnabled: () => ENABLED, run: showArming,
    },
    {
      id: 'arming.leave', labelKey: 'cmd.view.close', groupKey: GROUP, listed: false, isEnabled: () => ENABLED,
      run: ctx => {
        ctx.arming.followed.value = null
      },
    },
    {
      id: 'arming.modes', labelKey: 'flight.panel.actions', groupKey: GROUP, listed: false, isEnabled: () => ENABLED,
      run: ctx => showPanel(ctx, 'actions'),
    },
    fix(),
  ]
}
