// The vehicle's files, as the UI has them: the directory shown, what is in it, what is chosen, and the transfer that runs.
import type { ControlOutcome, FtpEntryInfo, FtpProgress, FtpSum } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** The names of the directories in each directory that was listed, by its path. */
export type Folders = ReadonlyMap<string, readonly string[]>

/** The files. */
export interface FtpStore {
  /** The directory shown. */
  path: ShallowRef<string>
  /** What is in it, or null until it was listed. */
  entries: ShallowRef<readonly FtpEntryInfo[] | null>
  /** The directories in each that was listed, by its path. */
  folders: ShallowRef<Folders>
  /** Those chosen. */
  chosen: ShallowRef<readonly FtpEntryInfo[]>
  /** How far the transfer is, or null for none. */
  progress: ShallowRef<FtpProgress | null>
  /** Whether something is being done. */
  busy: ShallowRef<boolean>
  /** Shows a directory. */
  open(path: string): Promise<ControlOutcome>
  /** Reads a file by its path, whatever is shown: its text, or null when it can't be had. */
  text(path: string): Promise<string | null>
  /** Reads files that are in the directory, one after the other, until one can't be. */
  read(names: readonly string[], take: (name: string, data: Uint8Array) => Promise<void> | void): Promise<ControlOutcome>
  /** Files of this computer's that were dropped here. */
  dropped: ShallowRef<readonly { name: string, data: Uint8Array }[]>
  /** The checksum of a file, as it was asked; null for none. */
  sum: ShallowRef<{ path: string, sum: number } | null>
  /** Asks the checksum of the first chosen. */
  ask(): Promise<FtpSum>
  /** Writes a file into the directory. */
  write(name: string, data: Uint8Array): Promise<ControlOutcome>
  /** Removes those chosen. */
  remove(): Promise<ControlOutcome>
  /** Makes a directory in it. */
  mkdir(name: string): Promise<ControlOutcome>
  /** Renames the first chosen. */
  rename(name: string): Promise<ControlOutcome>
  /** Stops what is done. */
  stop(): Promise<ControlOutcome>
}

/**
 * The path of something in a directory.
 *
 * @param directory the directory
 * @param name its name
 * @returns the path
 */
export function within(directory: string, name: string): string {
  return directory.endsWith('/') ? `${directory}${name}` : `${directory}/${name}`
}

/**
 * The directory a directory is in.
 *
 * @param path the directory
 * @returns the one it is in (the root's is the root)
 */
export function parentOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/'))) || '/'
}

/**
 * The entries in the order they are shown: directories first, then by name.
 *
 * @param entries the entries
 * @returns them in order
 */
export function ordered(entries: readonly FtpEntryInfo[]): FtpEntryInfo[] {
  const names = new Intl.Collator('en', { numeric: true })

  return [...entries].sort((a, b) => Number(b.directory) - Number(a.directory) || names.compare(a.name, b.name))
}

/** The state of the store. */
type State = Pick<FtpStore, 'path' | 'entries' | 'folders' | 'chosen' | 'progress' | 'busy'>

/**
 * What lists a directory.
 *
 * @param client the client
 * @param state the state
 * @returns it
 */
function lister(client: ToolClient, state: State): (path: string) => Promise<ControlOutcome> {
  return async path => {
    const result = await client.request('ftp.list', { path })
    if (!result.ok) {
      return result
    }
    state.path.value = path
    state.entries.value = ordered(result.entries)
    const inside = state.entries.value.filter(e => e.directory).map(e => e.name)
    state.folders.value = new Map(state.folders.value).set(path, inside)
    state.chosen.value = []

    return { ok: true }
  }
}

/**
 * Follows the transfer, and forgets the files once disconnected.
 *
 * @param client the client
 * @param state the state
 * @returns what stops it
 */
function follow(client: ToolClient, state: State): (() => void)[] {
  return [
    client.on('ftp.progress', now => {
      state.progress.value = now
    }),
    client.on('link.state', link => {
      if (link.kind === 'disconnected') {
        state.path.value = '/'
        state.entries.value = null
        state.folders.value = new Map()
        state.chosen.value = []
      }
    }),
  ]
}

/**
 * What says that something is being done while it is.
 *
 * @param busy says so
 * @returns it
 */
function whileBusy(busy: ShallowRef<boolean>): <T>(work: () => Promise<T>) => Promise<T> {
  return async work => {
    busy.value = true

    try {
      return await work()
    } finally {
      busy.value = false
    }
  }
}

/**
 * Asks a file's checksum.
 *
 * @param client the client
 * @param sum where it is kept
 * @param path the file
 * @returns it, or why not
 */
async function askSum(client: ToolClient, sum: FtpStore['sum'], path: string): Promise<FtpSum> {
  const result = await client.request('ftp.sum', { path })
  sum.value = result.ok ? { path, sum: result.sum } : null

  return result
}

/**
 * A file's text.
 *
 * @param client the client
 * @param path the file
 * @returns the text, or null when it can't be had
 */
async function textOf(client: ToolClient, path: string): Promise<string | null> {
  const result = await client.request('ftp.read', { path })

  return result.ok ? new TextDecoder().decode(result.data) : null
}

/**
 * Does something with each of several, one after the other, until it fails with one.
 *
 * @param all them
 * @param work what is done
 * @returns how it went
 */
async function oneByOne<T>(all: readonly T[], work: (one: T) => Promise<ControlOutcome>): Promise<ControlOutcome> {
  const [first, ...rest] = all
  const outcome: ControlOutcome = first === undefined ? { ok: true } : await work(first)

  return outcome.ok && rest.length > 0 ? oneByOne(rest, work) : outcome
}

/**
 * Reads a file.
 *
 * @param client the client
 * @param path the file
 * @param take takes what it holds
 * @returns how it went
 */
async function readOne(
  client: ToolClient, path: string, take: (data: Uint8Array) => Promise<void> | void,
): Promise<ControlOutcome> {
  const result = await client.request('ftp.read', { path })
  if (!result.ok) {
    return result
  }
  await take(result.data)

  return { ok: true }
}

/**
 * A state with nothing listed.
 *
 * @returns the state
 */
function nothingListed(): State {
  return {
    path: shallowRef('/'), entries: shallowRef(null), chosen: shallowRef([]), folders: shallowRef(new Map()),
    progress: shallowRef(null), busy: shallowRef(false),
  }
}

/**
 * The files over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createFtpStore(client: ToolClient, offs: (() => void)[]): FtpStore {
  const state = nothingListed()
  const { path, chosen } = state
  const [list, during] = [lister(client, state), whileBusy(state.busy)]
  // Something that changes the directory, which is then shown as it is.
  const changing = (work: () => Promise<ControlOutcome>): Promise<ControlOutcome> => during(async () => {
    const outcome = await work()
    await list(path.value)

    return outcome
  })
  const at = (name: string): string => within(path.value, name)
  const sum: FtpStore['sum'] = shallowRef(null)
  const here = (): string => at(chosen.value[0]!.name)
  offs.push(...follow(client, state))

  return {
    ...state,
    open: directory => during(() => list(directory)),
    text: file => textOf(client, file),
    read: (names, take) => during(() => oneByOne(names, name => readOne(client, at(name), take.bind(null, name)))),
    dropped: shallowRef([]), sum, ask: () => during(() => askSum(client, sum, here())),
    write: (name, data) => changing(() => client.request('ftp.write', { path: at(name), data })),
    remove: () => changing(() => oneByOne(chosen.value, ({ name, directory }) => (
      client.request('ftp.remove', { path: at(name), directory })
    ))),
    mkdir: name => changing(() => client.request('ftp.mkdir', { path: at(name) })),
    rename: name => changing(() => client.request('ftp.rename', { from: here(), to: at(name) })),
    stop: () => client.request('ftp.stop'),
  }
}
