// The commands of the Full Parameter List's panes (Drone Configurator's keys: Ctrl+/ goes to the search, F6 and Shift+F6 go
// from pane to pane), in the scope `params` the workspace makes active while the list is shown, and taking a change out of
// the changes to write. The list's own keys (the arrows in the list and in the search) stay with the list.
import { type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { FULL_LIST_PAGE, PANES, type Pane, toggled } from '../config/paramList'
import type { FlightContext } from './context'

/** The group of the parameters' commands. */
const GROUP = 'cmd.group.params'

/** The scope of the keys that work while the parameter list is shown. */
export const PARAMS_SCOPE = 'params'

/**
 * Whether the parameter list is shown.
 *
 * @param ctx the context
 * @returns the availability
 */
function shown(ctx: FlightContext): Availability {
  return ctx.paramList.panes.value === null ? disabled('params.reason.notShown') : ENABLED
}

/**
 * Gives a pane the focus: at once when the list is shown, else the list is shown and the pane gets it when it is there.
 *
 * @param ctx the context
 * @param pane the pane
 */
export function focusPane(ctx: FlightContext, pane: Pane): void {
  const panes = ctx.paramList.panes.value
  if (panes === null) {
    ctx.paramList.wanted.value = pane
    ctx.page.value = FULL_LIST_PAGE
    ctx.screen.value = 'config'

    return
  }
  panes.focus(pane)
}

/**
 * The pane after (or before) the one with the focus, round from the last to the first; the first (the last) when none has it.
 *
 * @param current the pane with the focus
 * @param backwards whether going back
 * @returns the pane
 */
export function nextPane(current: Pane | null, backwards: boolean): Pane {
  const step = backwards ? PANES.length - 1 : 1
  const at = current === null ? (backwards ? 0 : -1) : PANES.indexOf(current)

  return PANES[(at + step) % PANES.length]!
}

/** The argument of `params.focus`. */
const PANE_ARGS = {
  pane: {
    type: 'enum', labelKey: 'cmd.params.paneArg', options: PANES.map(pane => ({ value: pane, labelKey: `params.pane.${pane}` })),
  },
} as const

/** The argument of `params.pane`. */
const DIRECTION_ARGS = {
  backwards: { type: 'boolean', labelKey: 'cmd.params.backwardsArg', optional: true },
} as const

/** The argument of `params.discard` and `params.own`. */
const NAME_ARGS = { name: { type: 'string', labelKey: 'cmd.params.nameArg' } } as const

/**
 * The commands that move the focus in the list.
 *
 * @returns the commands
 */
function focusCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'params.search', labelKey: 'cmd.params.search', groupKey: GROUP, icon: 'search', weight: 60,
      keys: [{ chord: 'Ctrl+/', scope: PARAMS_SCOPE }],
      isEnabled: () => ENABLED,
      run: ctx => focusPane(ctx, 'search'),
    },
    {
      id: 'params.focus', labelKey: 'cmd.params.focus', groupKey: GROUP, listed: false, args: PANE_ARGS,
      isEnabled: shown,
      run: (ctx, args) => focusPane(ctx, args.pane as Pane),
    },
    {
      id: 'params.pane', labelKey: 'cmd.params.pane', groupKey: GROUP, listed: false, args: DIRECTION_ARGS,
      keys: [{ chord: 'F6', scope: PARAMS_SCOPE }, { chord: 'Shift+F6', scope: PARAMS_SCOPE, args: { backwards: true } }],
      isEnabled: shown,
      run: (ctx, args) => focusPane(ctx, nextPane(ctx.paramList.panes.value?.current() ?? null, args.backwards === true)),
    },
  ]
}

/**
 * The commands of the parameter list besides the files.
 *
 * @returns the commands
 */
export function paramListCommands(): Command<FlightContext>[] {
  return [
    ...focusCommands(),
    {
      id: 'params.discard', labelKey: 'cmd.params.discard', groupKey: GROUP, listed: false, args: NAME_ARGS,
      isEnabled: (ctx, args) => ((ctx.params.edits.value.get(String(args.name))?.draft ?? null) === null
        ? disabled('setup.reason.noDraft')
        : ENABLED),
      run: (ctx, args) => ctx.params.discard(String(args.name)),
    },
    {
      id: 'params.own', labelKey: 'cmd.params.own', groupKey: GROUP, listed: false, args: NAME_ARGS,
      isEnabled: () => ENABLED,
      run: ({ paramList: { own } }, args) => {
        own.value = toggled(own.value, String(args.name))
      },
    },
  ]
}
