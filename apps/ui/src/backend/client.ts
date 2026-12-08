import type { Events, Requests } from '@flight-deck/contract'
import { createClient, type Client, type Port } from '@flight-deck/ipc'

/** The requests that may take long: the vehicle's files, however big they are and however slow the link is. */
const PATIENT: ReadonlySet<string> = new Set<keyof Requests>(['ftp.list', 'ftp.read', 'ftp.write', 'ftp.remove', 'ftp.sum'])

/** The UI's client of the backend. */
export type BackendClient = Client<Requests, Events>

/**
 * Makes the backend client on a port.
 *
 * @param port the backend's port
 * @returns the client
 */
export function createBackendClient(port: Port): BackendClient {
  return createClient<Requests, Events>(port, { patient: PATIENT })
}
