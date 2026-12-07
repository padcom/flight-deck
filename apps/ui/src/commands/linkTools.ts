// The commands of the link's tools: the rates of its messages, what is sent on, signing, and following a GPS.
import type { Command } from '@flight-deck/commands'
import { outputTarget } from '../backend/linkTools'
import { remoteIdSetup } from '../backend/remoteId'
import { type FlightContext, isArmed, linked } from './context'
import { asked, given, toolCommand } from './tools'

const disarmed = given(ctx => !isArmed(ctx), 'flight.reason.armed')
const passphrase = given(ctx => ctx.tools.link.passphrase.value !== '', 'signing.reason.none')
const following = given(ctx => ctx.tools.link.follow.value.on, 'follow.reason.not')
const standing = given(ctx => !ctx.tools.link.follow.value.on, 'follow.reason.running')
const gps = given(ctx => ctx.tools.link.followForm.value.path !== '', 'ports.reason.none')
const whole = given(ctx => outputTarget(ctx.tools.link.form.value) !== null, 'flight.reason.targetIncomplete')

/**
 * The commands of signing.
 *
 * @returns the commands
 */
function signingCommands(): Command<FlightContext>[] {
  return [
    toolCommand('signing.use', [linked, passphrase], ctx => ctx.tools.link.sign(true)),
    toolCommand('signing.stop', [linked], ctx => ctx.tools.link.sign(false)),
    asked(toolCommand('signing.give', [linked, disarmed, passphrase], ctx => ctx.tools.link.giveKey(true)), true),
    asked(toolCommand('signing.takeAway', [linked, disarmed], ctx => ctx.tools.link.giveKey(false)), true),
  ]
}

/**
 * The commands of Remote ID.
 *
 * @returns the commands
 */
function remoteIdCommands(): Command<FlightContext>[] {
  const off = given(ctx => !ctx.tools.remoteId.state.value.on, 'remoteId.reason.running')
  const on = given(ctx => ctx.tools.remoteId.state.value.on, 'remoteId.reason.off')
  const complete = given(ctx => remoteIdSetup(ctx.tools.remoteId.form.value) !== null, 'remoteId.reason.missing')
  const calm = given(ctx => !ctx.tools.remoteId.state.value.emergency, 'remoteId.reason.declared')
  const declared = given(ctx => ctx.tools.remoteId.state.value.emergency, 'remoteId.reason.calm')

  return [
    asked(toolCommand('remoteId.start', [off, complete], ctx => ctx.tools.remoteId.start()), false),
    toolCommand('remoteId.stop', [on], ctx => ctx.tools.remoteId.stop()),
    asked(toolCommand('remoteId.emergency', [on, calm], ctx => ctx.tools.remoteId.declare(true)), true),
    toolCommand('remoteId.calm', [on, declared], ctx => ctx.tools.remoteId.declare(false)),
  ]
}

/**
 * The commands of the link's tools.
 *
 * @returns the commands, and those to be registered as pairs
 */
export function linkToolCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  return {
    commands: [
      ...signingCommands(),
      ...remoteIdCommands(),
      toolCommand('output.start', [whole], ctx => ctx.tools.link.send()),
      {
        ...toolCommand('output.stop', [], (ctx, args) => ctx.tools.link.stopSending(Number(args.id))), listed: false,
        args: { id: { type: 'number', labelKey: 'cmd.output.idArg', integer: true, min: 1 } },
      },
      asked(toolCommand('follow.start', [linked, standing, gps], ctx => ctx.tools.link.setFollow(true)), true),
      toolCommand('follow.stop', [following], ctx => ctx.tools.link.setFollow(false)),
    ],
    pairs: [{
      ...toolCommand('inspect.rate', [linked], (ctx, args) => ctx.tools.link.rate(Number(args.id), Number(args.hz))),
      args: {
        id: { type: 'number', labelKey: 'cmd.inspect.idArg', integer: true, min: 0, max: 16_777_215 },
        hz: { type: 'number', labelKey: 'cmd.inspect.hzArg', min: -1, max: 400, unit: 'Hz' },
      },
    }],
  }
}
