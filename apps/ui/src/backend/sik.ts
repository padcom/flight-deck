// The SiK radios' setup as the UI has it: the port, the two radios as they were read, and the settings typed for each.
import type { ControlOutcome, SikResult, SikSettings, SikSide, SikUpdateState, ToolPort } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { BackendClient } from './client'

/** One of the two radios. */
export type SikEnd = 'local' | 'remote'

/** The radios as they were read. */
export type SikRadios = Extract<SikResult, { /**
                                              *
                                              */
  ok: true
}>

/** The setup of the radios, for the page and the commands. */
export interface SikStore {
  /** The radio's port. */
  port: ShallowRef<ToolPort>
  /** The radios; null until they were read. */
  radios: ShallowRef<SikRadios | null>
  /** What was typed, by radio and setting number: only what differs from what was read. */
  typed: ShallowRef<Record<SikEnd, SikSettings>>
  /** Whether the radios are being talked to. */
  busy: ShallowRef<boolean>
  /** Reads the radios. */
  load(): Promise<ControlOutcome>
  /** Types a setting; null for what was read. */
  type(end: SikEnd, id: number, value: number | null): void
  /** Gives the far radio the settings of this one that must be the same. */
  copy(): void
  /** Writes what was typed. */
  save(): Promise<ControlOutcome>
  /** Gives the radios their factory settings. */
  reset(): Promise<ControlOutcome>
  /** Gives the radios the key they encrypt with. */
  key(key: string): Promise<ControlOutcome>
  /** The update of the radio's firmware; null when there was none. */
  updating: ShallowRef<SikUpdateState | null>
  /** Begins giving the radio a firmware: that of a file, or ArduPilot's. */
  update(image?: Uint8Array): Promise<ControlOutcome>
}

/** The settings both radios must have alike, or they do not hear each other. */
export const SHARED_SETTINGS: ReadonlySet<string> = new Set([
  'AIR_SPEED', 'NETID', 'ECC', 'MAVLINK', 'MIN_FREQ', 'MAX_FREQ', 'NUM_CHANNELS', 'LBT_RSSI', 'MANCHESTER', 'MAX_WINDOW',
])

/**
 * A radio's setting as it is to be.
 *
 * @param side the radio
 * @param typed what was typed for it
 * @param name the setting
 * @returns its value, or undefined when it has none of that name
 */
export function settingOf(side: SikSide, typed: SikSettings, name: string): number | undefined {
  const found = side.settings.find(setting => setting.name === name)

  return found === undefined ? undefined : typed[String(found.id)] ?? found.value
}

/** The refs of the store. */
type Refs = Pick<SikStore, 'port' | 'radios' | 'typed' | 'busy'>

/**
 * A radio as it was read.
 *
 * @param refs the store's refs
 * @param end which
 * @returns the radio, or null when it was not heard
 */
function sideOf(refs: Refs, end: SikEnd): SikSide | null {
  return refs.radios.value === null ? null : refs.radios.value[end]
}

/**
 * Types a setting.
 *
 * @param refs the store's refs
 * @param end the radio
 * @param id the setting's number
 * @param value its value, or null for what was read
 */
function type(refs: Refs, end: SikEnd, id: number, value: number | null): void {
  const read = sideOf(refs, end)?.settings.find(setting => setting.id === id)?.value
  const rest = Object.entries(refs.typed.value[end]).filter(([other]) => other !== String(id))
  const all = [null, read].includes(value) ? rest : [...rest, [String(id), value!] as const]
  refs.typed.value = { ...refs.typed.value, [end]: Object.fromEntries(all) }
}

/**
 * Gives the far radio the settings of this one that must be the same.
 *
 * @param refs the store's refs
 */
function copy(refs: Refs): void {
  const local = sideOf(refs, 'local')
  const remote = sideOf(refs, 'remote')

  if (local !== null && remote !== null) {
    remote.settings.filter(({ name }) => SHARED_SETTINGS.has(name)).forEach(({ id, name }) => {
      type(refs, 'remote', id, settingOf(local, refs.typed.value.local, name) ?? null)
    })
  }
}

/**
 * Talks to the radios, one thing at a time.
 *
 * @param refs the store's refs
 * @param work what is done
 * @returns how it went
 */
async function during<T extends ControlOutcome | SikResult>(refs: Refs, work: () => Promise<T>): Promise<T> {
  const { busy } = refs
  busy.value = true

  try {
    return await work()
  } finally {
    busy.value = false
  }
}

/**
 * Takes the radios that were read, or none.
 *
 * @param refs the store's refs
 * @param radios the radios
 */
function take(refs: Refs, radios: SikRadios | null): void {
  refs.radios.value = radios
  refs.typed.value = { local: {}, remote: {} }
}

/**
 * Changes something of the radios, which then restart: what was read no longer holds.
 *
 * @param refs the store's refs
 * @param work what is done
 * @returns how it went
 */
async function change(refs: Refs, work: () => Promise<ControlOutcome>): Promise<ControlOutcome> {
  const outcome = await during(refs, work)
  if (outcome.ok) {
    take(refs, null)
  }

  return outcome
}

/**
 * The store over a backend client.
 *
 * @param client the backend client
 * @param port the radio's port
 * @param offs takes what stops following it
 * @returns the store
 */
export function createSikStore(
  client: Pick<BackendClient, 'request' | 'on'>, port: ShallowRef<ToolPort>, offs: (() => void)[],
): SikStore {
  const refs: Refs = {
    port, radios: shallowRef(null), typed: shallowRef({ local: {}, remote: {} }), busy: shallowRef(false),
  }
  const updating = shallowRef<SikUpdateState | null>(null)
  offs.push(client.on('sik.updating', now => {
    updating.value = now
  }))

  const changed = (work: () => Promise<ControlOutcome>): Promise<ControlOutcome> => change(refs, work)

  return {
    ...refs,
    updating,
    load: async () => {
      const result = await during(refs, () => client.request('sik.load', port.value))
      take(refs, result.ok ? result : null)

      return result
    },
    type: (end, id, value) => type(refs, end, id, value),
    copy: () => copy(refs),
    save: () => changed(() => client.request('sik.save', { ...port.value, ...refs.typed.value })),
    key: key => changed(() => client.request('sik.key', { ...port.value, key, remote: sideOf(refs, 'remote') !== null })),
    update: image => changed(() => client.request('sik.update', { ...port.value, ...image === undefined ? {} : { image } })),
    reset: () => changed(() => client.request('sik.reset', { ...port.value, remote: sideOf(refs, 'remote') !== null })),
  }
}
