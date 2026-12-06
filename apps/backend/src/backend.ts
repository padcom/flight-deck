import { CONTRACT_VERSION, type AppInfo, type Events, type ParamsState, type Requests } from '@flight-deck/contract'
import { type Port, type Server, createServer } from '@flight-deck/ipc'
import type { ByteStream } from '@flight-deck/mavlink'
import { type LinkOptions, VehicleLink } from './link'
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
  /** How the link works. */
  link?: LinkOptions
}

/** The parameter list without a vehicle. */
const NOT_CONNECTED: ParamsState = { kind: 'failed', error: 'Not connected' }

/**
 * The handlers of the vehicle's requests.
 *
 * @param link the link
 * @returns the handlers
 */
function vehicleHandlers(link: VehicleLink): Omit<Parameters<typeof createServer<Requests, Events>>[1], 'app.info'> {
  return {
    'link.connect': target => link.connect(target),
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
  const link = new VehicleLink(openerWith(parts.openSim ?? simOpener()), {
    state: state => events.server?.emit('link.state', state),
    vehicle: state => events.server?.emit('vehicle.state', state),
    message: message => events.server?.emit('vehicle.message', message),
    params: {
      state: state => events.server?.emit('params.state', state),
      changed: entries => events.server?.emit('params.changed', entries),
    },
  }, parts.link)
  events.server = createServer<Requests, Events>(port, { 'app.info': () => info, ...vehicleHandlers(link) })

  return events.server
}
