// The commands of the passthrough to the vehicle's serial ports, and of the moving base.
import type { Command } from '@flight-deck/commands'
import { type FlightContext, isArmed, linked } from './context'
import { asked, given, toolCommand } from './tools'

const disarmed = given(ctx => !isArmed(ctx), 'flight.reason.armed')
const passing = given(ctx => ctx.tools.around.passthrough.value.on, 'passthrough.reason.not')
const idle = given(ctx => !ctx.tools.around.passthrough.value.on, 'passthrough.reason.running')
const followed = given(ctx => ctx.tools.around.base.value.on, 'base.reason.not')
const unknown = given(ctx => !ctx.tools.around.base.value.on, 'base.reason.running')
const gps = given(ctx => ctx.tools.around.baseForm.value.path !== '', 'ports.reason.none')

/**
 * Whether the base is to be the vehicle's rally point, which replaces those it has.
 *
 * @param ctx the app
 * @returns true when it is
 */
const rallies = (ctx: FlightContext): boolean => ctx.tools.around.baseForm.value.rally

/**
 * The commands.
 *
 * @returns them
 */
export function aroundCommands(): Command<FlightContext>[] {
  const start = asked(toolCommand('base.start', [unknown, gps], ctx => ctx.tools.around.setBase(true)), true)

  return [
    asked(toolCommand('passthrough.start', [linked, disarmed, idle], ctx => ctx.tools.around.setPassthrough(true)), false),
    toolCommand('passthrough.stop', [passing], ctx => ctx.tools.around.setPassthrough(false)),
    { ...start, confirmation: (ctx, args) => (rallies(ctx) ? start.confirmation!(ctx, args) : null) },
    toolCommand('base.stop', [followed], ctx => ctx.tools.around.setBase(false)),
  ]
}
