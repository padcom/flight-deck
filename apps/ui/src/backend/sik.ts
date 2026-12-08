// The SiK radios' setup as the UI has it: the port, the two radios as they were read, and the settings typed for each.
import type { ControlOutcome, SikResult, SikSettings, SikSide, SikSignal, SikUpdateState, ToolPort } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import { type Series, withValues } from '../flight/tuning'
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
  /** How well the radios hear, over time (s); null when they are not being asked. */
  signal: ShallowRef<Series | null>
  /** Begins asking how well the radios hear. */
  watch(): Promise<ControlOutcome>
  /** Asks no more. */
  unwatch(): Promise<ControlOutcome>
  /** The update of the radio's firmware; null when there was none. */
  updating: ShallowRef<SikUpdateState | null>
  /** Begins giving the radio a firmware: that of a file, or ArduPilot's. */
  update(image?: Uint8Array): Promise<ControlOutcome>
}

/** The settings of a radio with the SiK firmware, in its order. */
export const SIK_SETTINGS: readonly string[] = [
  'FORMAT',
  'SERIAL_SPEED',
  'AIR_SPEED',
  'NETID',
  'TXPOWER',
  'ECC',
  'MAVLINK',
  'OPPRESEND',
  'MIN_FREQ',
  'MAX_FREQ',
  'NUM_CHANNELS',
  'DUTY_CYCLE',
  'LBT_RSSI',
  'MANCHESTER',
  'RTSCTS',
  'MAX_WINDOW',
]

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

/** What a setting can be, where that is a few values (those of the SiK firmware and of RFD's). */
const CHOICES: Readonly<Record<string, readonly number[]>> = {
  SERIAL_SPEED: [1, 2, 4, 9, 19, 38, 57, 115, 230, 460],
  AIR_SPEED: [2, 4, 8, 12, 16, 19, 24, 32, 48, 56, 64, 96, 125, 128, 192, 250],
  ECC: [0, 1], MAVLINK: [0, 1, 2], OPPRESEND: [0, 1], MANCHESTER: [0, 1], RTSCTS: [0, 1],
}

/**
 * What a setting can be.
 *
 * @param name its name
 * @param value what it is
 * @returns its values, what it is among them; null for any number
 */
export function sikChoices(name: string, value: number): number[] | null {
  const known = CHOICES[name]

  return known === undefined ? null : [...new Set([...known, value])].sort((a, b) => a - b)
}

/**
 * The settings of a radio as a file, as the radio lists them.
 *
 * @param side the radio
 * @param typed what was typed for it
 * @returns the text
 */
export function sikText(side: SikSide, typed: SikSettings): string {
  return side.settings.map(({ id, name }) => `S${id}:${name}=${settingOf(side, typed, name)}\n`).join('')
}

/**
 * The settings in a file.
 *
 * @param text the file
 * @returns the value of each, by name; but the format's, which is the firmware's own
 */
export function sikSettings(text: string): Map<string, number> {
  const found = [...text.matchAll(/^(?:S\d+:\s*)?(?<name>[A-Z][A-Z0-9_/&]*)\s*=\s*(?<value>-?\d+)\s*$/gmu)]

  return new Map(found.map(({ groups }) => [groups!.name!, Number(groups!.value)] as const).filter(([name]) => name !== 'FORMAT'))
}

/** How long the signal is drawn (s). */
const SHOWN_S = 120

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
 * The signal over time, and one more moment of it.
 *
 * @param series it so far
 * @param values the moment's; none when the radio did not say
 * @param time the moment (s)
 * @returns it with the moment
 */
function signalAfter(series: Series, values: SikSignal['values'], time: number): Series {
  return values === undefined ? series : withValues(series, values, time, SHOWN_S)
}

/**
 * Follows how well the radios hear.
 *
 * @param client the client
 * @param signal where it is kept
 * @returns what follows it no more
 */
function followSignal(client: Pick<BackendClient, 'on'>, signal: ShallowRef<Series | null>): () => void {
  let start = 0

  return client.on('sik.signal', ({ on, values }) => {
    if (signal.value === null) {
      start = Date.now()
    }
    const longer = signalAfter(signal.value ?? [[], [], [], [], []], values, (Date.now() - start) / 1000)
    signal.value = on ? longer : null
  })
}

/**
 * Follows what the backend says of the radios: the update, and how well they hear.
 *
 * @param client the client
 * @param offs where what follows them no more is put
 * @returns both
 */
function follow(client: Pick<BackendClient, 'on'>, offs: (() => void)[]): Pick<SikStore, 'updating' | 'signal'> {
  const updating = shallowRef<SikUpdateState | null>(null)
  const signal = shallowRef<Series | null>(null)
  offs.push(followSignal(client, signal), client.on('sik.updating', now => {
    updating.value = now
  }))

  return { updating, signal }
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
  const followed = follow(client, offs)
  const changed = (work: () => Promise<ControlOutcome>): Promise<ControlOutcome> => change(refs, work)

  return {
    ...refs,
    ...followed,
    watch: () => client.request('sik.watch', port.value),
    unwatch: () => client.request('sik.unwatch'),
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
