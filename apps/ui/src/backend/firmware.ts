// Install Firmware as the UI has it: what ArduPilot's server has firmware for (asked when the user says), what is chosen of it
// (or a file of the user's), and where the writing is, which the backend does (firmware.*).
import type {
  ControlOutcome, FirmwareCatalog, FirmwareRelease, FirmwareState, FirmwareVehicle,
} from '@flight-deck/contract'
import { type InjectionKey, type ShallowRef, inject, shallowRef } from 'vue'
import type { BackendClient } from './client'

/** No writing. */
export const FIRMWARE_IDLE: FirmwareState = { phase: 'idle', progress: 0, erased: false }

/** The phases in which no writing runs. */
const RESTING = new Set<FirmwareState['phase']>(['idle', 'done', 'failed'])

/** A file of the user's. */
export interface FirmwareFile {
  /** Its text. */
  text: string
  /** What it is for, in its own words. */
  summary: string
}

/** What is chosen. */
export interface FirmwareChosen {
  /** The kind of vehicle. */
  vehicle: FirmwareVehicle
  /** The board's name; empty for none yet. */
  platform: string
  /** The version, by where it is; empty for none yet. */
  url: string
  /** A file, instead of all that. */
  file: FirmwareFile | null
}

/** The firmware, for the screen and the commands. */
export interface FirmwareStore {
  /** Where the writing is. */
  state: ShallowRef<FirmwareState>
  /** What there is firmware for; null until it was asked. */
  catalog: ShallowRef<FirmwareCatalog | null>
  /** Whether the server is being asked. */
  loading: ShallowRef<boolean>
  /** The versions of what is chosen. */
  releases: ShallowRef<readonly FirmwareRelease[]>
  /** What is chosen. */
  chosen: ShallowRef<FirmwareChosen>
  /** Asks what there is firmware for. */
  load(): Promise<void>
  /** Chooses; another board or vehicle brings its versions, the first of them chosen. */
  choose(what: Partial<FirmwareChosen>): Promise<void>
  /** Whether a writing runs. */
  busy(): boolean
  /** Starts writing what is chosen to the board at a port, or at any that appears. */
  flash(port: string | null): Promise<ControlOutcome>
  /** Stops the writing. */
  cancel(): Promise<ControlOutcome>
  /** Stops following the backend. */
  dispose(): void
}

/** Nothing chosen. */
const NOTHING: FirmwareChosen = { vehicle: 'Copter', platform: '', url: '', file: null }

/** The refs of a store. */
type Refs = Pick<FirmwareStore, 'state' | 'catalog' | 'loading' | 'releases' | 'chosen'>

/**
 * Takes the versions that came, the first chosen.
 *
 * @param refs the store's refs
 * @param releases the versions
 */
function take(refs: Refs, releases: readonly FirmwareRelease[]): void {
  refs.releases.value = releases
  refs.chosen.value = { ...refs.chosen.value, url: releases[0]?.url ?? '' }
}

/**
 * Brings the versions of what is chosen, and chooses the first.
 *
 * @param client the backend client
 * @param refs the store's refs
 */
async function bring(client: BackendClient, refs: Refs): Promise<void> {
  const { platform, vehicle } = refs.chosen.value
  take(refs, [])

  if (platform !== '') {
    const releases = await client.request('firmware.releases', { platform, vehicle })
    const now = refs.chosen.value

    // Another choice made meanwhile brings its own.
    if (now.platform === platform && now.vehicle === vehicle) {
      take(refs, releases)
    }
  }
}

/**
 * What there is firmware for.
 *
 * @param client the backend client
 * @returns it, or why that is not known
 */
async function catalogOf(client: BackendClient): Promise<FirmwareCatalog> {
  try {
    return await client.request('firmware.catalog')
  } catch (error) {
    return { ok: false, reasonKey: 'firmware.reason.server', reasonParams: { why: String(error) } }
  }
}

/**
 * Asks what there is firmware for, and chooses the likely board.
 *
 * @param client the backend client
 * @param refs the store's refs
 */
async function ask(client: BackendClient, refs: Refs): Promise<void> {
  const { catalog, chosen, loading } = refs
  loading.value = true
  const found = await catalogOf(client)
  catalog.value = found
  loading.value = false

  if (found.ok) {
    chosen.value = { ...chosen.value, platform: found.sure ?? chosen.value.platform }
    await bring(client, refs)
  }
}

/**
 * The refs of a store that follow the backend.
 *
 * @param client the backend client
 * @returns the refs, and what stops following
 */
function follow(client: BackendClient): { refs: Refs, off: () => void } {
  const refs: Refs = {
    state: shallowRef(FIRMWARE_IDLE), catalog: shallowRef(null), loading: shallowRef(false), releases: shallowRef([]),
    chosen: shallowRef(NOTHING),
  }
  const off = client.on('firmware.state', s => {
    refs.state.value = s
  })

  return { refs, off }
}

/**
 * The store over a backend client.
 *
 * @param client the backend client
 * @returns the store
 */
export function createFirmwareStore(client: BackendClient): FirmwareStore {
  const { refs, off } = follow(client)
  const { chosen, state } = refs

  return {
    ...refs,
    load: () => ask(client, refs),
    choose: async what => {
      chosen.value = { ...chosen.value, ...what }

      if ('platform' in what || 'vehicle' in what) {
        await bring(client, refs)
      }
    },
    busy: () => !RESTING.has(state.value.phase),
    flash: port => {
      const { file, url } = chosen.value

      return client.request('firmware.flash', { firmware: file === null ? { url } : { file: file.text }, port })
    },
    cancel: () => client.request('firmware.cancel'),
    dispose: off,
  }
}

/** Where the store is provided. */
export const FIRMWARE: InjectionKey<FirmwareStore> = Symbol('firmware')

/**
 * The firmware store the app provided.
 *
 * @returns the store
 */
export function useFirmware(): FirmwareStore {
  const store = inject(FIRMWARE)
  if (store === undefined) {
    throw new Error('No firmware store was provided')
  }

  return store
}
