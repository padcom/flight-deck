import {
  CONTRACT_VERSION, type AppInfo, type Events, type MetadataResult, type ParamsState, type Requests, type SerialPortInfo,
} from '@flight-deck/contract'
import { type Port, type Server, createServer } from '@flight-deck/ipc'
import type { ByteStream } from '@flight-deck/mavlink'
import { type SerialPortClass, listPorts } from '@flight-deck/transports'
import { type LinkOptions, VehicleLink } from './link'
import { type MetadataOptions, MetadataSource, kindOfHeartbeat, releasedVersion } from './metadata'
import { openerWith } from './openers'
import { simOpener } from './sim'

/** What the backend knows of where it runs, given by whoever starts it. */
export interface BackendEnvironment {
  /** The application's version. */
  version: string
  /** The operating system (Node's `process.platform`). */
  platform: string
  /** The processor architecture (Node's `process.arch`). */
  arch: string
}

/** What the backend is built with, besides its environment (tests give their own). */
export interface BackendParts {
  /** Opens a stream to the simulator (default: a simulated Copter in the backend). */
  openSim?: () => Promise<ByteStream>
  /** Makes serial ports (default: `serialport`'s; tests give its mock). */
  serialPort?: SerialPortClass
  /** Lists the computer's serial ports (default: `serialport`'s binding). */
  listPorts?: () => Promise<SerialPortInfo[]>
  /** How the link works. */
  link?: LinkOptions
  /** The folder of the user's cache, where ArduPilot's parameter definitions are kept (none: nothing is kept). */
  cacheDir?: string | undefined
  /** How the parameter definitions are fetched (tests give a fake fetch and clock). */
  metadata?: Omit<MetadataOptions, 'cacheDir' | 'userAgent'>
}

/** The UI's request handlers but `app.info`. */
type VehicleHandlers = Omit<Parameters<typeof createServer<Requests, Events>>[1], 'app.info'>

/** The parameter list without a vehicle. */
const NOT_CONNECTED: ParamsState = { kind: 'failed', error: 'Not connected' }

/**
 * ArduPilot's parameter definitions for the connected vehicle: its kind from its heartbeat, its version from its
 * AUTOPILOT_VERSION (the read the parameters share).
 *
 * @param link the link
 * @param source where the definitions come from
 * @returns them, or why not
 */
async function vehicleMetadata(link: VehicleLink, source: MetadataSource): Promise<MetadataResult> {
  const params = link.params()
  if (params === null) {
    return { kind: 'none', reasonKey: 'vehicle.notConnected' }
  }
  const kind = kindOfHeartbeat(link.vehicle().heartbeat)
  if (kind === null) {
    return { kind: 'none', reasonKey: 'metadata.unsupportedVehicle' }
  }

  return source.definitions(kind, releasedVersion(await params.firmwareVersion()))
}

/**
 * The handlers of the vehicle's requests.
 *
 * @param link the link
 * @param source where the parameter definitions come from
 * @param ports lists the serial ports (default: `serialport`'s binding)
 * @returns the handlers
 */
function vehicleHandlers(link: VehicleLink, source: MetadataSource, ports?: () => Promise<SerialPortInfo[]>): VehicleHandlers {
  return {
    'link.connect': target => link.connect(target),
    'link.ports': () => (ports ?? listPorts)(),
    'link.disconnect': () => link.disconnect(),
    'link.state': () => link.state(),
    'vehicle.state': () => link.vehicle(),
    'vehicle.messages': () => link.messages(),
    'vehicle.arm': () => link.control(c => c.arm()),
    'vehicle.disarm': () => link.control(c => c.disarm()),
    'vehicle.setMode': ({ mode }) => link.control(c => c.setMode(mode)),
    'vehicle.takeoff': ({ altitude }) => link.control(c => c.takeoff(altitude)),
    'params.download': () => link.params()?.download() ?? Promise.resolve(NOT_CONNECTED),
    'params.state': () => link.params()?.state() ?? { kind: 'none' },
    'params.list': () => link.params()?.list() ?? [],
    'params.set': ({ name, value }) => link.params()?.set(name, value)
      ?? Promise.resolve({ ok: false, reasonKey: 'vehicle.notConnected' }),
    'params.metadata': () => vehicleMetadata(link, source),
    'params.defaults': () => link.params()?.defaults() ?? null,
  }
}

/**
 * Starts answering the UI on a port.
 *
 * @param port the UI's end of the channel
 * @param environment the application's version and the system it runs on
 * @param parts what the backend is built with
 * @returns the server, to send events and to stop
 */
export function startBackend(port: Port, environment: BackendEnvironment, parts: BackendParts = {}): Server<Requests, Events> {
  const info: AppInfo = { name: 'Flight Deck', contract: CONTRACT_VERSION, ...environment }
  const events: { server: Server<Requests, Events> | null } = { server: null }
  const link = new VehicleLink(openerWith(parts.openSim ?? simOpener(), { serialPort: parts.serialPort }), {
    state: state => events.server?.emit('link.state', state),
    vehicle: state => events.server?.emit('vehicle.state', state),
    message: message => events.server?.emit('vehicle.message', message),
    params: {
      state: state => events.server?.emit('params.state', state),
      changed: entries => events.server?.emit('params.changed', entries),
    },
  }, parts.link)
  const source = new MetadataSource({
    cacheDir: parts.cacheDir ?? null,
    userAgent: `FlightDeck/${environment.version} (+https://github.com/padcom/flight-deck)`,
    ...parts.metadata,
  })
  const handlers = vehicleHandlers(link, source, parts.listPorts)
  events.server = createServer<Requests, Events>(port, { 'app.info': () => info, ...handlers })

  return events.server
}
