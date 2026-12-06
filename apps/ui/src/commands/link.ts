// The link's commands: connect to the simulator in the backend, connect to a target the user gives (a pair: `link.connect`
// takes the target, `link.connect.ask` asks for it), and disconnect.
import type { LinkState, LinkTarget } from '@flight-deck/contract'
import { type Args, type ArgsSchema, type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type FlightContext, allOf } from './context'

/** The group of the link's commands. */
const GROUP = 'cmd.group.link'

/** The arguments of `link.connect`: how, and where (UDP needs a port; TCP a host and a port; the simulator neither). */
export const CONNECT_ARGS: ArgsSchema = {
  kind: {
    type: 'enum',
    labelKey: 'cmd.link.kind',
    options: [
      { value: 'sim', labelKey: 'cmd.link.kindSim' },
      { value: 'udp', labelKey: 'cmd.link.kindUdp' },
      { value: 'tcp', labelKey: 'cmd.link.kindTcp' },
    ],
  },
  host: { type: 'string', labelKey: 'cmd.link.host', optional: true },
  port: { type: 'number', labelKey: 'cmd.link.port', integer: true, min: 1, max: 65_535, optional: true },
}

/** The values the connect dialog starts from the first time: MAVLink's usual UDP port on this computer. */
export const CONNECT_DEFAULTS: Args = { kind: 'udp', host: '127.0.0.1', port: 14_550 }

/**
 * A host given: text that is not blank, trimmed.
 *
 * @param value the argument
 * @returns the host, or undefined
 */
function hostOf(value: Args[string] | undefined): string | undefined {
  const host = typeof value === 'string' ? value.trim() : ''

  return host === '' ? undefined : host
}

/**
 * A port given.
 *
 * @param value the argument
 * @returns the port, or undefined
 */
function portOf(value: Args[string] | undefined): number | undefined {
  return typeof value === 'number' ? value : undefined
}

/** How each kind of link makes its target from the arguments (null: something it needs is missing). */
const TARGETS: Readonly<Record<string, (args: Args) => LinkTarget | null>> = {
  sim: () => ({ kind: 'sim' }),
  udp: args => {
    const [host, port] = [hostOf(args.host), portOf(args.port)]
    if (port === undefined) {
      return null
    }

    return host === undefined ? { kind: 'udp', port } : { kind: 'udp', port, host }
  },
  tcp: args => {
    const [host, port] = [hostOf(args.host), portOf(args.port)]

    return host === undefined || port === undefined ? null : { kind: 'tcp', host, port }
  },
}

/**
 * The target of `link.connect`'s arguments.
 *
 * @param args the arguments
 * @returns the target, or null when something it needs is missing
 */
export function targetOf(args: Args): LinkTarget | null {
  return TARGETS[String(args.kind)]?.(args) ?? null
}

/**
 * Whether a connection may be started: not while one is being made.
 *
 * @param ctx the context
 * @returns the availability
 */
function idle(ctx: FlightContext): Availability {
  return ctx.vehicle.link.value.kind === 'connecting' ? disabled('flight.reason.connecting') : ENABLED
}

/**
 * Connects, and says so when the connection failed.
 *
 * @param ctx the context
 * @param target where to
 * @returns the link
 */
async function connect(ctx: FlightContext, target: LinkTarget): Promise<LinkState> {
  const link = await ctx.vehicle.connect(target)
  if (link.kind === 'failed') {
    ctx.toasts.push({ id: 'link-failed', severity: 'error', text: ctx.say('flight.toast.connectFailed', { error: link.error }) })
  }

  return link
}

/**
 * Whether the arguments name a whole target (none given: the asking command, which asks for them).
 *
 * @param args the arguments
 * @returns the availability
 */
function complete(args: Args): Availability {
  return args.kind === undefined || targetOf(args) !== null ? ENABLED : disabled('flight.reason.targetIncomplete')
}

/**
 * The link's commands.
 *
 * @returns the commands (`link.connect` is to be registered as a pair)
 */
export function linkCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const sim: Command<FlightContext> = {
    id: 'link.connect-sim', labelKey: 'cmd.link.connectSim', buttonLabelKey: 'cmd.link.connectSimButton', groupKey: GROUP,
    icon: 'connect', weight: 95, isEnabled: idle, run: ctx => connect(ctx, { kind: 'sim' }),
  }
  const disconnect: Command<FlightContext> = {
    id: 'link.disconnect', labelKey: 'cmd.link.disconnect', groupKey: GROUP, icon: 'disconnect', weight: 60,
    isEnabled: ctx => (ctx.vehicle.link.value.kind === 'disconnected' ? disabled('flight.reason.notLinked') : ENABLED),
    run: ctx => ctx.vehicle.disconnect(),
  }
  const to: Command<FlightContext> = {
    id: 'link.connect', labelKey: 'cmd.link.connect', buttonLabelKey: 'cmd.link.connectButton', groupKey: GROUP,
    icon: 'connect', weight: 90, args: CONNECT_ARGS,
    isEnabled: (ctx, args) => allOf(ctx, [idle, () => complete(args)]),
    run: (ctx, args) => connect(ctx, targetOf(args)!),
  }

  return { commands: [sim, disconnect], pairs: [to] }
}
