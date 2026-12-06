import { CONTRACT_VERSION, type AppInfo, type Events, type Requests } from '@flight-deck/contract'
import { createServer, type Port, type Server } from '@flight-deck/ipc'

/** What the backend knows of where it runs, given by whoever starts it. */
export interface BackendEnvironment {
  /** The application's version. */
  version: string
  /** The operating system (Node's `process.platform`). */
  platform: string
  /** The processor architecture (Node's `process.arch`). */
  arch: string
}

/**
 * Starts answering the UI on a port.
 *
 * @param port the UI's end of the channel
 * @param environment the application's version and the system it runs on
 * @returns the server, to send events and to stop
 */
export function startBackend(port: Port, environment: BackendEnvironment): Server<Requests, Events> {
  const info: AppInfo = { name: 'Flight Deck', contract: CONTRACT_VERSION, ...environment }

  return createServer<Requests, Events>(port, {
    'app.info': () => info,
  })
}
