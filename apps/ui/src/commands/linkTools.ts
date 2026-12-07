// The commands of the link's tools: the rates of its messages, what is sent on, signing, and following a GPS.
import type { ArgsSchema, Command } from '@flight-deck/commands'
import { TRANSPONDER_MODES, type TransponderSetup } from '@flight-deck/contract'
import { outputTarget } from '../backend/linkTools'
import { remoteIdSetup } from '../backend/remoteId'
import { recordingCsv } from '../tools/recording'
import { aroundCommands } from './around'
import { type FlightContext, isArmed, linked } from './context'
import { asked, given, toolCommand } from './tools'

/** The argument that names a passphrase that is kept. */
const NAME_ARGS: ArgsSchema = { name: { type: 'string', labelKey: 'cmd.signing.nameArg' } }

/** ArduPilot's support proxy. */
const SUPPORT = 'support.ardupilot.org'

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
    {
      ...toolCommand('signing.load', [], async (ctx, args) => {
        const { keys, passphrase: typed } = ctx.tools.link
        const opened = await keys.open(String(args.name))
        if (opened === null) {
          return { ok: false, reasonKey: 'signing.reason.sealed' }
        }
        typed.value = opened

        return { ok: true }
      }),
      listed: false, args: NAME_ARGS,
    },
    {
      ...toolCommand('signing.forget', [], (ctx, args) => {
        ctx.tools.link.keys.forget(String(args.name))

        return Promise.resolve({ ok: true })
      }),
      listed: false, args: NAME_ARGS,
    },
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
 * The commands that record the sensors.
 *
 * @returns the commands
 */
function sensorCommands(): Command<FlightContext>[] {
  const idle = given(ctx => ctx.tools.link.recorded.value === null, 'sensors.reason.recording')
  const recording = given(ctx => ctx.tools.link.recorded.value !== null, 'sensors.reason.not')

  return [
    toolCommand('sensors.record', [linked, idle], ctx => {
      ctx.tools.link.recorded.value = []

      return Promise.resolve({ ok: true })
    }),
    toolCommand('sensors.save', [recording], ctx => {
      ctx.files.save('sensors.csv', recordingCsv(ctx.tools.link.recorded.value!))
      ctx.tools.link.recorded.value = null

      return Promise.resolve({ ok: true })
    }),
  ]
}

/**
 * Reads registers of a device on a bus of the vehicle's.
 *
 * @returns the command, to be registered as a pair
 */
function registerPair(): Command<FlightContext> {
  const byte = (name: string): ArgsSchema => ({
    [name]: { type: 'number', labelKey: `cmd.device.${name}Arg`, integer: true, min: 0, max: 255 },
  })

  return {
    ...toolCommand('device.read', [linked], async (ctx, args) => {
      const [bus, address, register, count] = ['bus', 'address', 'register', 'count'].map(name => Number(args[name] ?? 0))
      const name = String(args.device ?? '')
      const result = await ctx.tools.link.registers({
        kind: name === '' ? 'i2c' : 'spi', name, bus: bus!, address: address!, register: register!, count: count!,
      })
      if (!result.ok) {
        return result
      }
      const data = result.data.map(value => value.toString(16).padStart(2, '0')).join(' ')
      const text = ctx.say('device.read', { register: register!, data })
      ctx.toasts.push({ id: 'device.read', severity: 'info', long: true, text })

      return { ok: true }
    }),
    args: {
      device: { type: 'string', labelKey: 'cmd.device.deviceArg', optional: true },
      ...byte('bus'), ...byte('address'), ...byte('register'),
      count: { type: 'number', labelKey: 'cmd.device.countArg', integer: true, min: 1, max: 128 },
    },
  }
}

/**
 * Gives the link to ArduPilot's support proxy, where someone who helps can reach the vehicle.
 *
 * @returns the command, to be registered as a pair
 */
function supportPair(): Command<FlightContext> {
  return {
    ...toolCommand('output.support', [linked], ({ tools: { link } }, args) => {
      link.form.value = {
        ...link.form.value, what: 'mavlink', kind: 'udpout', host: SUPPORT, port: Number(args.port), control: true,
        atStart: false,
      }

      return link.send()
    }),
    args: { port: { type: 'number', labelKey: 'cmd.output.supportArg', integer: true, min: 1, max: 65_535 } },
  }
}

/**
 * Tells the transponder what to send.
 *
 * @returns the command
 */
function transponderCommand(): Command<FlightContext> {
  return {
    ...toolCommand('transponder.set', [linked], (ctx, args) => ctx.tools.link.transpond({
      mode: args.mode as TransponderSetup['mode'], squawk: String(args.squawk), flight: String(args.flight ?? ''),
    })),
    listed: false,
    args: {
      mode: {
        type: 'enum', labelKey: 'cmd.transponder.modeArg',
        options: TRANSPONDER_MODES.map(value => ({ value, labelKey: `transponder.mode.${value}` })),
      },
      squawk: { type: 'string', labelKey: 'cmd.transponder.squawkArg' },
      flight: { type: 'string', labelKey: 'cmd.transponder.flightArg', optional: true },
    },
  }
}

/**
 * The commands of the vehicle's other components: its transponder, and those that have parameters.
 *
 * @returns the commands
 */
function componentCommands(): Command<FlightContext>[] {
  return [
    transponderCommand(),
    {
      ...toolCommand('component.read', [linked], (ctx, args) => ctx.tools.link.readComponent(Number(args.component))),
      listed: false, args: { component: { type: 'number', labelKey: 'cmd.component.componentArg', integer: true } },
    },
    {
      ...toolCommand('component.set', [linked, disarmed], (ctx, args) => (
        ctx.tools.link.setComponent(String(args.name), Number(args.value)))),
      listed: false,
      args: {
        name: { type: 'string', labelKey: 'cmd.component.nameArg' },
        value: { type: 'number', labelKey: 'cmd.component.valueArg' },
      },
    },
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
      ...sensorCommands(),
      ...aroundCommands(),
      ...componentCommands(),
      toolCommand('output.start', [whole], ctx => ctx.tools.link.send()),
      {
        ...toolCommand('output.stop', [], (ctx, args) => ctx.tools.link.stopSending(Number(args.id))), listed: false,
        args: { id: { type: 'number', labelKey: 'cmd.output.idArg', integer: true, min: 1 } },
      },
      asked(toolCommand('follow.start', [linked, standing, gps], ctx => ctx.tools.link.setFollow(true)), true),
      toolCommand('follow.stop', [following], ctx => ctx.tools.link.setFollow(false)),
    ],
    pairs: [supportPair(), registerPair(), {
      ...toolCommand('signing.keep', [passphrase], async (ctx, args) => (
        await ctx.tools.link.keys.keep(String(args.name), ctx.tools.link.passphrase.value)
          ? { ok: true }
          : { ok: false, reasonKey: 'signing.reason.unsafe' }
      )),
      args: NAME_ARGS,
    }, {
      ...toolCommand('inspect.rate', [linked], (ctx, args) => ctx.tools.link.rate(Number(args.id), Number(args.hz))),
      args: {
        id: { type: 'number', labelKey: 'cmd.inspect.idArg', integer: true, min: 0, max: 16_777_215 },
        hz: { type: 'number', labelKey: 'cmd.inspect.hzArg', min: -1, max: 400, unit: 'Hz' },
      },
    }],
  }
}
