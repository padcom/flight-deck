// The commands of Flight Data's docking layout: show a panel and close one, put one in a window of
// its own and back, make one larger or smaller (the
// keyboard's way to do what dragging the bars does), and put every panel back where Mission Planner has it.
import { type ArgsSchema, type Availability, type Command, ENABLED, type Entry, disabled } from '@flight-deck/commands'
import { DOCK_RESIZES, type DockResize } from '@flight-deck/design'
import { type DockHandle, FLIGHT_PANELS, TABS } from '../flight/dock'
import { type Check, type FlightContext, allOf } from './context'
import { nextTick } from 'vue'

/** The panels that a simple layout goes without. */
const EXPERT = ['status', 'servo', 'tuning', 'transponder']

/** The group of the layout's commands. */
const GROUP = 'cmd.group.view'

/** The argument that names a panel. */
const PANEL_ARGS = {
  panel: {
    type: 'enum',
    labelKey: 'cmd.view.panelArg',
    options: FLIGHT_PANELS.map(panel => ({ value: panel, labelKey: `flight.panel.${panel}` })),
  },
} as const satisfies ArgsSchema

/** The arguments of `view.resize`. */
const RESIZE_ARGS: ArgsSchema = {
  ...PANEL_ARGS,
  change: {
    type: 'enum',
    labelKey: 'cmd.view.changeArg',
    options: DOCK_RESIZES.map(change => ({ value: change, labelKey: `cmd.view.change.${change}` })),
  },
}

/**
 * The layout is on the screen.
 *
 * @param ctx the context
 * @returns the availability
 */
const shown: Check = ctx => (ctx.dock.handle.value !== null && ctx.screen.value === 'flight'
  ? ENABLED
  : disabled('flight.reason.notShown'))

/**
 * Whether a panel is in a window of its own.
 *
 * @param ctx the context
 * @param panel the panel
 * @returns true when it is
 */
const isOut = (ctx: FlightContext, panel: unknown): boolean => ctx.dock.handle.value?.poppedOut.includes(String(panel)) === true

/**
 * A panel is open.
 *
 * @param panel the panel
 * @returns the check
 */
const opened = (panel: unknown): Check => ctx => (ctx.dock.open.value.some(one => one === panel)
  ? ENABLED
  : disabled('flight.reason.closed'))

/**
 * Whether a panel can be put in a window of its own, or resized: the layout is shown, and it is in it.
 *
 * @param ctx the context
 * @param panel the panel
 * @returns the availability
 */
function docked(ctx: FlightContext, panel: unknown): Availability {
  return allOf(ctx, [shown, opened(panel), () => (isOut(ctx, panel) ? disabled('flight.reason.isOut') : ENABLED)])
}

/**
 * The palette's rows of a command of a panel: one per panel.
 *
 * @param id the command
 * @returns the rows, of a context
 */
function panelEntries(id: string): (ctx: FlightContext) => Entry[] {
  return ctx => FLIGHT_PANELS.map(panel => ({
    id, args: { panel }, label: ctx.say(`cmd.${id}Of`, { panel: ctx.say(`flight.panel.${panel}`) }),
  }))
}

/**
 * The palette's rows of `view.resize`: one per panel and change.
 *
 * @param ctx the context
 * @returns the rows
 */
function resizeEntries(ctx: FlightContext): Entry[] {
  const label = (panel: string, change: string): string => ctx.say('cmd.view.resizeOf', {
    panel: ctx.say(`flight.panel.${panel}`), change: ctx.say(`cmd.view.change.${change}`),
  })

  return FLIGHT_PANELS.flatMap(panel => DOCK_RESIZES.map(change => ({
    id: 'view.resize', args: { panel, change }, label: label(panel, change),
  })))
}

/**
 * Shows a panel of Flight Data, on its screen.
 *
 * @param ctx the context
 * @param panel the panel
 */
export async function showPanel(ctx: FlightContext, panel: string): Promise<void> {
  await ctx.go('flight')
  await nextTick()
  ctx.dock.handle.value?.show(panel)
}

/**
 * Puts a panel in a window of its own, and tells the user when it could not be.
 *
 * @param ctx the context
 * @param panel the panel
 */
async function popOut(ctx: FlightContext, panel: string): Promise<void> {
  const inWindow = await ctx.dock.handle.value?.popOut(panel)
  if (inWindow !== true) {
    ctx.toasts.push({ id: 'view.popOutFailed', severity: 'error', text: ctx.say('flight.toast.popOutFailed') })
  }
}

/**
 * The commands that show and close a panel.
 *
 * @returns the commands
 */
function openCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'view.show', keys: TABS.slice(0, 9).map((panel, i) => ({ chord: `Ctrl+${i + 1}`, args: { panel } })),
      labelKey: 'cmd.view.show', groupKey: GROUP, weight: 30, args: PANEL_ARGS,
      entries: panelEntries('view.show'), isEnabled: () => ENABLED, run: (ctx, args) => showPanel(ctx, String(args.panel)),
    },
    {
      id: 'view.close', labelKey: 'cmd.view.close', groupKey: GROUP, icon: 'close', weight: 30, args: PANEL_ARGS,
      entries: panelEntries('view.close'),
      isEnabled: (ctx, args) => allOf(ctx, [
        opened(args.panel), () => (ctx.dock.handle.value === null ? disabled('flight.reason.notShown') : ENABLED),
      ]),
      run: (ctx, args) => ctx.dock.handle.value?.close(String(args.panel)),
    },
  ]
}

/**
 * The layout's commands.
 *
 * @returns the commands
 */
export function viewCommands(): Command<FlightContext>[] {
  const handle = (ctx: FlightContext): DockHandle | null => ctx.dock.handle.value

  return [
    ...openCommands(),
    {
      id: 'view.popOut', labelKey: 'cmd.view.popOut', groupKey: GROUP, icon: 'pop-out', weight: 30, args: PANEL_ARGS,
      entries: panelEntries('view.popOut'), isEnabled: (ctx, args) => docked(ctx, args.panel),
      run: (ctx, args) => popOut(ctx, String(args.panel)),
    },
    {
      id: 'view.dock', labelKey: 'cmd.view.dock', groupKey: GROUP, icon: 'dock-back', weight: 30, args: PANEL_ARGS,
      entries: panelEntries('view.dock'),
      isEnabled: (ctx, args) => (isOut(ctx, args.panel) ? ENABLED : disabled('flight.reason.notOut')),
      run: (ctx, args) => handle(ctx)?.dockBack(String(args.panel)),
    },
    {
      id: 'view.resize', labelKey: 'cmd.view.resize', groupKey: GROUP, weight: 20, args: RESIZE_ARGS, entries: resizeEntries,
      isEnabled: (ctx, args) => docked(ctx, args.panel),
      run: (ctx, args) => handle(ctx)?.resize(String(args.panel), args.change as DockResize),
    },
    {
      id: 'view.simple', labelKey: 'cmd.view.simple', groupKey: GROUP, weight: 30, isEnabled: ctx => shown(ctx),
      run: ctx => EXPERT.forEach(panel => handle(ctx)?.close(panel)),
    },
    {
      id: 'view.reset', labelKey: 'cmd.view.reset', groupKey: GROUP, icon: 'refresh', weight: 30,
      isEnabled: ctx => shown(ctx), run: ctx => handle(ctx)?.reset(),
    },
  ]
}
