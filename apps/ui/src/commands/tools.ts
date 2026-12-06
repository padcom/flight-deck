// The commands of Setup's smaller tools: the RTK corrections, the compass/motor calibration (which arms the motors: held to
// confirm), the terminal and the Bluetooth module.
import type { ControlOutcome } from '@flight-deck/contract'
import { type Args, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { rtkSource } from '../backend/toolStores'
import { calibrating } from './calibration'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/**
 * A check of a condition.
 *
 * @param holds whether it holds
 * @param reasonKey why not
 * @returns the check
 */
export function given(holds: (ctx: FlightContext) => boolean, reasonKey: string): Check {
  return ctx => (holds(ctx) ? ENABLED : disabled(reasonKey))
}

/**
 * A command of a tool.
 *
 * @param id its id
 * @param checks its preconditions
 * @param run what it asks of the backend; a refusal is told to the user
 * @returns the command (labelled `cmd.<id>`, its button `cmd.<id>Button`)
 */
export function toolCommand(
  id: string,
  checks: readonly Check[],
  run: (ctx: FlightContext, args: Args) => Promise<ControlOutcome>,
): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, buttonLabelKey: `cmd.${id}Button`, groupKey: 'cmd.group.tools', weight: 20,
    isEnabled: ctx => allOf(ctx, checks), run: async (ctx, args) => report(ctx, await run(ctx, args)),
  }
}

/**
 * A command that is asked first.
 *
 * @param command the command
 * @param hold whether it is held to confirm
 * @returns the command
 */
export function asked(command: Command<FlightContext>, hold: boolean): Command<FlightContext> {
  const { id } = command

  return {
    ...command, dangerous: true, confirmation: () => ({ titleKey: `cmd.${id}Title`, bodyKey: `cmd.${id}Body`, hold }),
  }
}

/** The phases in which the RTK corrections run. */
const SENDING = new Set(['opening', 'on'])

/** The phases in which the motors may be turning. */
const TURNING = new Set(['starting', 'running', 'stopping'])

/**
 * Whether the compass/motor calibration may have the motors turning.
 *
 * @param ctx the context
 * @returns true when it may
 */
const turning = (ctx: FlightContext): boolean => TURNING.has(ctx.tools.mot.state.value.phase)

/**
 * The commands of the RTK corrections.
 *
 * @returns the commands
 */
function rtkCommands(): Command<FlightContext>[] {
  const sending = (ctx: FlightContext): boolean => SENDING.has(ctx.tools.rtk.state.value.phase)

  return [
    toolCommand('rtk.start', [
      given(ctx => !sending(ctx), 'rtk.reason.running'),
      given(ctx => rtkSource(ctx.tools.rtk.form.value) !== null, 'rtk.reason.missing'),
    ], ctx => ctx.tools.rtk.start()),
    toolCommand('rtk.stop', [given(sending, 'rtk.reason.notRunning')], ctx => ctx.tools.rtk.stop()),
  ]
}

/**
 * The commands of the compass/motor calibration.
 *
 * @returns the commands
 */
function compassMotCommands(): Command<FlightContext>[] {
  const idle = given(ctx => !turning(ctx) && !calibrating(ctx), 'cal.reason.busy')
  const disarmed = given(ctx => !isArmed(ctx), 'cal.reason.armed')

  return [
    asked(toolCommand('cal.compassmot.start', [linked, disarmed, idle], ctx => ctx.tools.mot.start()), true),
    toolCommand('cal.compassmot.stop', [given(turning, 'cal.reason.notRunning')], ctx => ctx.tools.mot.stop()),
  ]
}

/**
 * The commands of the terminal and the Bluetooth module.
 *
 * @returns the commands
 */
function portCommands(): Command<FlightContext>[] {
  const open = (ctx: FlightContext): boolean => ctx.tools.terminal.state.value.path !== null
  const idle = given(ctx => !ctx.tools.bluetooth.busy.value, 'bluetooth.busy')
  const chosen = given(ctx => ctx.tools.bluetooth.setup.value.path !== '', 'ports.reason.none')
  const isOpen = given(open, 'terminal.reason.closed')

  return [
    toolCommand('terminal.open', [
      given(ctx => !open(ctx), 'ports.reason.inUse'),
      given(ctx => ctx.tools.terminal.port.value.path !== '', 'ports.reason.none'),
    ], ctx => ctx.tools.terminal.open()),
    toolCommand('terminal.close', [isOpen], ctx => ctx.tools.terminal.close()),
    {
      ...toolCommand('terminal.send', [isOpen], (ctx, args) => ctx.tools.terminal.send(String(args.line ?? ''))),
      args: { line: { type: 'string', labelKey: 'terminal.line', optional: true } },
    },
    toolCommand('bluetooth.setup', [idle, chosen], async ctx => {
      const outcome = await ctx.tools.bluetooth.save()
      if (outcome.ok) {
        ctx.toasts.push({ id: 'bluetooth-done', severity: 'success', text: ctx.say('bluetooth.done') })
      }

      return outcome
    }),
  ]
}

/**
 * The commands of the tools.
 *
 * @returns the commands
 */
export function toolCommands(): Command<FlightContext>[] {
  return [...rtkCommands(), ...compassMotCommands(), ...portCommands()]
}
