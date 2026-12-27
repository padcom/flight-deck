// ArduPilot's parameter definitions kept on this computer, to be there without internet: whether there are any, the versions
// there are to download, and their download.
import type { ControlOutcome, DefinitionsVehicle, Requests } from '@flight-deck/contract'
import type { ToolClient } from './toolStores'

/** The versions there are, by the kind of vehicle. */
export type DefinitionVersions = Requests['definitions.versions']['result']

/** The definitions. */
export interface DefinitionStore {
  /** Whether none are kept. */
  missing(): Promise<boolean>
  /** The versions there are to download, asked for until the server says them. */
  versions(): Promise<DefinitionVersions>
  /** Downloads those of a version (null: the latest). */
  download(vehicle: DefinitionsVehicle, version: string | null): Promise<ControlOutcome>
}

/**
 * The store over a backend client.
 *
 * @param client the backend client
 * @returns the store
 */
export function createDefinitionStore(client: ToolClient): DefinitionStore {
  const known: DefinitionVersions = {}

  return {
    missing: () => client.request('definitions.missing'),
    versions: async () => {
      const found = Object.keys(known).length > 0 ? {} : await client.request('definitions.versions')

      return Object.assign(known, found)
    },
    download: (vehicle, version) => client.request('definitions.download', { vehicle, version }),
  }
}
