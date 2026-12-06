// The commands of Setup's smaller tools: the RTK corrections, the compass/motor calibration (which arms the motors: held to
// confirm), the terminal and the Bluetooth module.
import type { ControlOutcome } from '@flight-deck/contract'
import { type Args, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { rtkSource } from '../backend/toolStores'
import { calibrating } from './calibration'
import { limitsOf, mapped } from '../backend/joystick'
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
 * The commands of the joystick.
 *
 * @returns the commands
 */
function joystickCommands(): Command<FlightContext>[] {
  const off = given(ctx => !ctx.tools.joystick.on.value, 'joystick.reason.running')
  const flying = given(ctx => ctx.tools.joystick.on.value, 'joystick.reason.off')
  const chosen = given(ctx => mapped(ctx.tools.joystick.channels.value), 'joystick.reason.notMapped')
  const here = given(ctx => ctx.tools.joystick.pad() !== null, 'joystick.reason.gone')
  const start = toolCommand('joystick.start', [linked, off, here, chosen], ctx => {
    const { values } = ctx.params
    const limits = limitsOf(name => values.value.get(name)?.value)

    return ctx.tools.joystick.start(limits, key => {
      ctx.toasts.push({ id: 'joystick-ended', severity: 'error', text: `${ctx.say('joystick.ended')} ${ctx.say(key)}` })
    })
  })

  return [
    asked(start, true),
    toolCommand('joystick.stop', [flying], ctx => ctx.tools.joystick.stop()),
  ]
}

/**
 * The commands of the antenna tracker and the WiFi bridge.
 *
 * @returns the commands
 */
function vehicleToolCommands(): Command<FlightContext>[] {
  const following = (ctx: FlightContext): boolean => ctx.tools.tracker.state.value.on
  const free = given(ctx => !ctx.tools.esp.busy.value, 'esp.reason.busy')
  const disarmed = given(ctx => !isArmed(ctx), 'esp.reason.armed')
  const read = given(ctx => ctx.tools.esp.settings.value !== null, 'esp.reason.notRead')

  return [
    toolCommand('tracker.start', [
      given(ctx => !following(ctx), 'tracker.reason.running'),
      given(ctx => ctx.tools.tracker.setup.value.path !== '', 'ports.reason.none'),
    ], ctx => ctx.tools.tracker.start()),
    toolCommand('tracker.stop', [given(following, 'tracker.reason.off')], ctx => ctx.tools.tracker.stop()),
    toolCommand('esp.load', [linked, free], ctx => ctx.tools.esp.load()),
    asked(toolCommand('esp.save', [linked, free, read, disarmed], ctx => ctx.tools.esp.save()), false),
  ]
}

/** The phases in which a CubeID is updated. */
const UPDATING = new Set(['download', 'wait', 'write'])

/**
 * The commands of the devices and the scripts.
 *
 * @returns the commands
 */
function deviceCommands(): Command<FlightContext>[] {
  const updating = (ctx: FlightContext): boolean => UPDATING.has(ctx.tools.cubeid.state.value.phase)
  const showing = (ctx: FlightContext): boolean => ctx.tools.flow.on.value
  const ported = (tool: 'cubeid' | 'flow'): Check => given(ctx => ctx.tools[tool].port.value.path !== '', 'ports.reason.none')
  const disarmed = given(ctx => !isArmed(ctx), 'scripting.reason.armed')
  const idle = given(ctx => !showing(ctx), 'flow.reason.running')
  const free = given(ctx => !updating(ctx), 'cubeid.reason.running')

  return [
    asked(toolCommand('cubeid.start', [free, ported('cubeid')], ctx => ctx.tools.cubeid.start()), true),
    toolCommand('cubeid.stop', [given(updating, 'cubeid.reason.off')], ctx => ctx.tools.cubeid.stop()),
    toolCommand('flow.start', [idle, ported('flow')], ctx => ctx.tools.flow.start()),
    toolCommand('flow.stop', [given(showing, 'flow.reason.off')], ctx => ctx.tools.flow.stop()),
    asked(toolCommand('scripting.restart', [linked, disarmed], ctx => ctx.tools.stopScripts(true)), false),
    asked(toolCommand('scripting.stop', [linked, disarmed], ctx => ctx.tools.stopScripts(false)), false),
  ]
}

/**
 * The commands of the DroneCAN nodes.
 *
 * @returns the commands
 */
function canCommands(): Command<FlightContext>[] {
  const following = given(ctx => ctx.tools.can.on.value !== null, 'can.reason.off')
  const disarmed = given(ctx => !isArmed(ctx), 'can.reason.armed')
  const chosen = [
    linked,
    given(ctx => ctx.tools.can.node.value !== null, 'can.reason.node'),
    given(ctx => !ctx.tools.can.busy.value, 'can.reason.busy'),
  ]
  const differs = given(ctx => ctx.tools.can.changed.value.length > 0, 'can.reason.same')

  return [
    toolCommand('can.start', [linked, disarmed], ctx => ctx.tools.can.start()),
    toolCommand('can.stop', [following], ctx => ctx.tools.can.stop()),
    toolCommand('can.read', chosen, ctx => ctx.tools.can.read()),
    asked(toolCommand('can.write', [...chosen, disarmed, differs], ctx => ctx.tools.can.write()), false),
    asked(toolCommand('can.restart', [...chosen, disarmed], ctx => ctx.tools.can.restart()), false),
  ]
}

/**
 * The commands of the tools.
 *
 * @returns the commands
 */
export function toolCommands(): Command<FlightContext>[] {
  return [
    ...rtkCommands(),
    ...compassMotCommands(),
    ...portCommands(),
    ...joystickCommands(),
    ...vehicleToolCommands(),
    ...deviceCommands(),
    ...canCommands(),
  ]
}
