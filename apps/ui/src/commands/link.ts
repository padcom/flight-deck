// The link's commands: connect to the simulator in the backend, connect to a target the user gives (a pair: `link.connect`
// takes the target, `link.connect.ask` asks for it, offering the serial ports there are and the usual baud rates), list the
// serial ports, and disconnect.
import type { LinkHeard, LinkState, LinkTarget, SerialPortInfo } from '@flight-deck/contract'
import { type Args, type ArgsSchema, type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { targetText } from '../flight/model'
import { type FlightContext, allOf, isArmed, report } from './context'

/** The group of the link's commands. */
const GROUP = 'cmd.group.link'

/** The most vehicles the simulator simulates on one link (the backend's limit). */
export const MAX_SIM_VEHICLES = 8

/**
 * When an argument is asked for.
 *
 * @param is the kinds of link it is of
 * @returns when
 */
function kinds(...is: string[]): { arg: string, is: string[] } {
  return { arg: 'kind', is }
}

/**
 * The arguments of `link.connect`: how, and where. UDP listens on a port, on the local address `listen` (every interface by
 * default); UDP out and TCP need the vehicle's host and port; a serial port its path and baud rate; the simulator nothing, or
 * how many vehicles it simulates on the link.
 */
export const CONNECT_ARGS: ArgsSchema = {
  kind: {
    type: 'enum',
    labelKey: 'cmd.link.kind',
    options: [
      { value: 'sim', labelKey: 'cmd.link.kindSim' },
      { value: 'serial', labelKey: 'cmd.link.kindSerial' },
      { value: 'udp', labelKey: 'cmd.link.kindUdp' },
      { value: 'udpout', labelKey: 'cmd.link.kindUdpOut' },
      { value: 'tcp', labelKey: 'cmd.link.kindTcp' },
      { value: 'ws', labelKey: 'cmd.link.kindWs' },
      { value: 'ble', labelKey: 'cmd.link.kindBle' },
    ],
  },
  path: { type: 'string', labelKey: 'cmd.link.path', optional: true, when: kinds('serial') },
  baud: { type: 'number', labelKey: 'cmd.link.baud', integer: true, min: 1, optional: true, when: kinds('serial') },
  listen: { type: 'string', labelKey: 'cmd.link.listen', optional: true, when: kinds('udp') },
  host: { type: 'string', labelKey: 'cmd.link.host', optional: true, when: kinds('udpout', 'tcp') },
  port: {
    type: 'number', labelKey: 'cmd.link.port', integer: true, min: 1, max: 65_535, optional: true,
    when: kinds('udp', 'udpout', 'tcp'),
  },
  url: { type: 'string', labelKey: 'cmd.link.url', optional: true, when: kinds('ws') },
  vehicles: {
    type: 'number', labelKey: 'cmd.link.vehicles', integer: true, min: 1, max: MAX_SIM_VEHICLES, optional: true,
    when: kinds('sim'),
  },
}

/** Every interface of this computer: where a UDP link listens unless told otherwise (Mission Planner's UDP does too). */
export const ANY_ADDRESS = '0.0.0.0'

/** The baud rate of a flight controller on USB (ArduPilot's SERIAL0_BAUD default). */
export const USB_BAUD = 115_200

/** The baud rates offered (Mission Planner's): 57600 for SiK telemetry radios, 115200 for USB, 921600 for fast UARTs. */
export const BAUD_RATES: readonly number[] = [
  4800, 9600, 14_400, 19_200, 28_800, 38_400, 57_600, 115_200, 230_400, 460_800, 921_600, 1_500_000, 2_000_000,
]

/** The values the connect dialog starts from the first time: MAVLink's usual UDP port, on every interface. */
export const CONNECT_DEFAULTS: Args = { kind: 'udp', listen: ANY_ADDRESS, port: 14_550, baud: USB_BAUD }

/**
 * A text given (a host, a serial port's path): not blank, trimmed.
 *
 * @param value the argument
 * @returns the text, or undefined
 */
function textOf(value: Args[string] | undefined): string | undefined {
  const host = typeof value === 'string' ? value.trim() : ''

  return host === '' ? undefined : host
}

/**
 * A number given (a port, a baud rate).
 *
 * @param value the argument
 * @returns the number, or undefined
 */
function numberOf(value: Args[string] | undefined): number | undefined {
  return typeof value === 'number' ? value : undefined
}

/** How each kind of link makes its target from the arguments (null: something it needs is missing). */
const TARGETS: Readonly<Record<string, (args: Args) => LinkTarget | null>> = {
  sim: args => {
    const vehicles = numberOf(args.vehicles)

    return vehicles === undefined || vehicles <= 1 ? { kind: 'sim' } : { kind: 'sim', vehicles }
  },
  udp: args => {
    const [host, port] = [textOf(args.listen) ?? textOf(args.host), numberOf(args.port)]
    if (port === undefined) {
      return null
    }

    return host === undefined ? { kind: 'udp', port } : { kind: 'udp', port, host }
  },
  udpout: args => {
    const [host, port] = [textOf(args.host), numberOf(args.port)]

    return host === undefined || port === undefined ? null : { kind: 'udpout', host, port }
  },
  tcp: args => {
    const [host, port] = [textOf(args.host), numberOf(args.port)]

    return host === undefined || port === undefined ? null : { kind: 'tcp', host, port }
  },
  ble: () => ({ kind: 'ble', name: '', id: 0 }),
  ws: args => {
    const url = textOf(args.url) ?? textOf(args.host)

    return url === undefined || !/^wss?:\/\//u.test(url) ? null : { kind: 'ws', url }
  },
  serial: args => {
    const [path, baud] = [textOf(args.path), numberOf(args.baud)]

    return path === undefined || baud === undefined ? null : { kind: 'serial', path, baud }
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
 * Whether a Bluetooth LE device is being chosen.
 *
 * @param ctx the app
 * @returns enabled, or why not
 */
function choosing(ctx: FlightContext): Availability {
  return ctx.tools.ble.choosing.value === null ? disabled('ble.reason.not') : ENABLED
}

/**
 * Connects to a Bluetooth LE device the user chooses.
 *
 * @param ctx the app
 * @returns where the vehicle is; null when none was chosen, or it can't be connected to, which is said
 */
async function openBle(ctx: FlightContext): Promise<LinkTarget | null> {
  try {
    const opened = await ctx.tools.ble.open()

    return opened === null ? null : { kind: 'ble', ...opened }
  } catch (error) {
    const text = ctx.say('flight.toast.connectFailed', { error: error instanceof Error ? error.message : String(error) })
    ctx.toasts.push({ id: 'link-failed', severity: 'error', text })

    return null
  }
}

/** The choice of a Bluetooth LE device. */
const BLE: Command<FlightContext>[] = [
  {
    id: 'ble.choose', labelKey: 'cmd.ble.choose', groupKey: GROUP, args: { id: { type: 'string', labelKey: 'cmd.ble.device' } },
    isEnabled: choosing, run: (ctx, args) => ctx.tools.ble.choose(String(args.id)),
  },
  { id: 'ble.cancel', labelKey: 'cmd.ble.cancel', groupKey: GROUP, isEnabled: choosing, run: ctx => ctx.tools.ble.choose('') },
]

/**
 * The message that says what came on a link no vehicle was heard on: bytes that are no MAVLink on a serial port may be at the
 * wrong baud rate.
 *
 * @param heard what came
 * @param target where it came from
 * @returns the message's key
 */
function heardKey(heard: LinkHeard, target: LinkTarget): string {
  const serial = heard.kind === 'noise' && target.kind === 'serial'

  return `flight.toast.heard.${heard.kind}${serial ? 'Serial' : ''}`
}

/**
 * Why a connection failed, in words: what came instead of a vehicle when that is known, else the error.
 *
 * @param ctx the context
 * @param link the link that failed
 * @returns the words
 */
function failureText(ctx: FlightContext, link: Extract<LinkState, { kind: 'failed' }>): string {
  const { heard, target } = link
  if (heard === undefined || target.kind === 'sim') {
    return ctx.say('flight.toast.connectFailed', { error: link.error })
  }

  return ctx.say(heardKey(heard, target), { target: targetText(target), bytes: heard.bytes, lines: heard.lines.join(' / ') })
}

/**
 * Connects, and says so when the connection failed.
 *
 * @param ctx the context
 * @param target where to
 * @returns the link
 */
export async function connect(ctx: FlightContext, target: LinkTarget): Promise<LinkState> {
  const opened = target.kind === 'ble' ? await openBle(ctx) : target
  if (opened === null) {
    return ctx.vehicle.link.value
  }
  const link = await ctx.vehicle.connect(opened)
  if (link.kind === 'failed') {
    ctx.toasts.push({ id: 'link-failed', severity: 'error', text: failureText(ctx, link) })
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
 * How a serial port is named in the connect dialog: its path, and who made it when it says.
 *
 * @param port the port
 * @returns its words
 */
export function portLabel(port: SerialPortInfo): string {
  return port.manufacturer === undefined ? port.path : `${port.path} (${port.manufacturer})`
}

/**
 * What the connect dialog offers: the serial ports there are now (none: the path is typed) and the usual baud rates.
 *
 * @param ctx the context
 * @returns the choices by argument
 */
export async function connectChoices(ctx: FlightContext): Promise<ArgChoices> {
  const ports = await ctx.vehicle.ports().catch((): SerialPortInfo[] => [])

  return {
    path: ports.map(port => {
      const speed = ctx.preferences.portSpeeds.value[port.path]

      return { value: port.path, label: portLabel(port), ...speed === undefined ? {} : { sets: { baud: String(speed) } } }
    }),
    baud: BAUD_RATES.map(baud => ({ value: String(baud), label: String(baud) })),
  }
}

/**
 * Lists the serial ports in a toast, for the user to see what the computer has (a flight controller on USB, a radio).
 *
 * @param ctx the context
 * @returns the ports
 */
async function showPorts(ctx: FlightContext): Promise<SerialPortInfo[]> {
  const ports = await ctx.vehicle.ports()
  const text = ports.length === 0
    ? ctx.say('flight.toast.noPorts')
    : ctx.say('flight.toast.ports', { ports: ports.map(portLabel).join(', ') })
  ctx.toasts.push({ id: 'link-ports', severity: 'info', text })

  return ports
}

/**
 * Keeps what a connection was made with, for the dialog to start from; what is only of other kinds of link is kept too.
 *
 * @param ctx the context
 * @param args the arguments
 */
function remember(ctx: FlightContext, args: Args): void {
  const { connection } = ctx.preferences
  connection.value = { ...connection.value, ...args }
}

/**
 * Looks for a vehicle on the serial ports, and connects to it.
 *
 * @param ctx the context
 */
async function findAndConnect(ctx: FlightContext): Promise<void> {
  ctx.toasts.push({ id: 'link-find', severity: 'info', text: ctx.say('flight.toast.finding') })
  const target = await ctx.vehicle.find()
  if (target === null) {
    ctx.toasts.push({ id: 'link-find', severity: 'error', text: ctx.say('flight.toast.notFound') })
  } else {
    remember(ctx, { ...target })
    await connect(ctx, target)
  }
}

/** The command that finds the vehicle. */
const FIND: Command<FlightContext> = {
  id: 'link.find', labelKey: 'cmd.link.find', groupKey: GROUP, icon: 'connect', weight: 70,
  isEnabled: ctx => (['disconnected', 'failed'].includes(ctx.vehicle.link.value.kind)
    ? ENABLED
    : disabled('flight.reason.linked')),
  run: findAndConnect,
}

/**
 * Has the telemetry sent again: the vehicles are asked for it, or the connection that ended is made again.
 *
 * @param ctx the context
 */
async function resume(ctx: FlightContext): Promise<void> {
  const link = ctx.vehicle.link.value
  if (link.kind === 'failed') {
    await connect(ctx, link.target)
  } else if (report(ctx, await ctx.vehicle.askAgain()).ok) {
    ctx.toasts.push({ id: 'link-telemetry', severity: 'success', text: ctx.say('flight.toast.telemetry') })
  }
}

/** The command that has the telemetry sent again. */
const TELEMETRY: Command<FlightContext> = {
  id: 'link.telemetry', labelKey: 'cmd.link.telemetry', groupKey: GROUP, icon: 'connect', weight: 65,
  isEnabled: ctx => allOf(ctx, [
    idle, () => (ctx.vehicle.link.value.kind === 'disconnected' ? disabled('flight.reason.notLinked') : ENABLED),
  ]),
  run: resume,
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
    // A vehicle that flies can't be commanded, nor followed, without its link.
    dangerous: true,
    confirmation: ctx => (isArmed(ctx) ? { titleKey: 'cmd.link.disconnectTitle', bodyKey: 'cmd.link.disconnectBody' } : null),
    run: ctx => ctx.vehicle.disconnect(),
  }
  const ports: Command<FlightContext> = {
    id: 'link.ports', labelKey: 'cmd.link.ports', groupKey: GROUP, weight: 50, isEnabled: () => ENABLED,
    run: showPorts,
  }
  const to: Command<FlightContext> = {
    id: 'link.connect', labelKey: 'cmd.link.connect', buttonLabelKey: 'cmd.link.connectButton', groupKey: GROUP,
    icon: 'connect', weight: 90, args: CONNECT_ARGS,
    isEnabled: (ctx, args) => allOf(ctx, [idle, () => complete(args)]),
    run: (ctx, args) => {
      remember(ctx, args)

      return connect(ctx, targetOf(args)!)
    },
  }

  return { commands: [sim, disconnect, ports, FIND, TELEMETRY, ...BLE], pairs: [to] }
}
