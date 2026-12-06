import type { Events, Requests } from '@flight-deck/contract'
import { createClient, type Client, type Port } from '@flight-deck/ipc'

/** The UI's client of the backend. */
export type BackendClient = Client<Requests, Events>

/**
 * Makes the backend client on a port.
 *
 * @param port the backend's port
 * @returns the client
 */
export function createBackendClient(port: Port): BackendClient {
  return createClient<Requests, Events>(port)
}
