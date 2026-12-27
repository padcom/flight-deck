// The vehicle's parameters as the UI sees them: the values by name (from `params.list`, then the backend's `params.changed`),
// the state of the list (`params.state`), ArduPilot's definitions for the vehicle (`params.metadata`, read with param-metadata's
// parseMetadata once per connection, after the download), and what the person does to them: drafts, and their writes through
// `params.set`, which reads back what the vehicle took; the values at the last complete download (what a reset puts back), and
// the firmware's defaults when the vehicle sent them with the list (`params.defaults`). A field gets its FieldFacts from here
// (the vehicle's value, the draft, the value the draft was begun on, where its write is), so param-metadata's statusOf tells a
// conflict, a write under way, a verified or a rejected one. The parameters are the selected vehicle's (the backend keeps each
// vehicle's, and sends the events of the selected one): another vehicle selected, the store forgets and reads that one's.
import { injectable } from '../injectable'
import type {
  LinkState, MetadataResult, ParamDefault, ParamEntry, ParamSetOutcome, ParamsState,
} from '@flight-deck/contract'
import {
  type FieldFacts, type Initial, type KeepOrTake, MAV_PARAM_TYPES, type Metadata, type ParamEntry as ListEntry, type ParamMeta,
  type WriteState, initialOf, listParams, parseMetadata, settled,
} from '@flight-deck/param-metadata'
import { type Ref, type ShallowRef, ref, shallowRef, watch } from 'vue'
import { withChips } from './chips'
import type { BackendClient } from './client'

/** Why the vehicle did not take a value: a message key of the UI and its parameters. */
export interface Rejection {
  /** The message's key. */
  key: string
  /** Its parameters. */
  params: Record<string, string | number>
}

/** What the person did to one parameter: a draft, and where its write is. */
export interface Edit {
  /** The draft (null: none). */
  draft: number | null
  /** The vehicle's value when the draft was begun. */
  basis: number | undefined
  /** Where the write is. */
  write: WriteState
  /** Why the last write was rejected. */
  rejection?: Rejection
}

/** The definitions of the parameters: not asked for yet, coming, read, or why there are none (a message key of the UI). */
export type MetadataState
  = | { kind: 'none' }
    | { kind: 'loading' }
    | { kind: 'ready', metadata: Metadata, source: string, version: string | null }
    | { kind: 'missing', reasonKey: string, problem?: string }

/** The parameters, for the screens and the commands. */
export interface ParamStore {
  /** The state of the list. */
  state: Ref<ParamsState>
  /** The values known, by name (replaced whole on each change). */
  values: ShallowRef<ReadonlyMap<string, ParamEntry>>
  /** The parameters' definitions. */
  metadata: ShallowRef<MetadataState>
  /** The drafts and writes, by name (replaced whole on each change). */
  edits: ShallowRef<ReadonlyMap<string, Edit>>
  /** The values at the last complete download (null: none yet), what a reset puts back. */
  initial: ShallowRef<Initial | null>
  /** The firmware's default of every parameter, when the vehicle gave them with the list (null: not known). */
  defaults: ShallowRef<ReadonlyMap<string, number> | null>
  /** Whether the vehicle has a parameter. */
  has(name: string): boolean
  /** What a field of the parameter knows. */
  facts(name: string): FieldFacts
  /** Why its last write was rejected. */
  rejection(name: string): Rejection | undefined
  /** Its type on the vehicle (INT8 … REAL32), if known. */
  typeOf(name: string): string | undefined
  /** Its definition, if the definitions are read and have it. */
  meta(name: string): ParamMeta | undefined
  /** The names of the parameters with a draft, in name order. */
  drafted(): string[]
  /** Downloads every parameter, then reads their definitions. */
  download(): Promise<ParamsState>
  /** Asks for the definitions again when there were none (they may have been downloaded since). */
  describe(): Promise<void>
  /** Reads some of them again. Answers how many the vehicle gave. */
  refresh(names: readonly string[]): Promise<number>
  /** Whether the list is a file's, without a vehicle: then changes are made at once. */
  ofFile: ShallowRef<boolean>
  /** Takes the list of a file, without a vehicle. */
  openFile(entries: readonly ParamEntry[]): void
  /** Makes (or replaces) the draft of a parameter. */
  draft(name: string, value: number): void
  /** Drops the draft of a parameter (a write said before is forgotten with it). */
  discard(name: string): void
  /** Settles a conflict: keeps the draft over the vehicle's new value, or takes the vehicle's value. */
  settle(name: string, choice: KeepOrTake): void
  /** Writes a parameter's draft, and reads back what the vehicle took (null: there was no draft). */
  write(name: string): Promise<ParamSetOutcome | null>
  /** Writes every draft, one after the other. */
  writeAll(): Promise<void>
  /** The parameter files of ready-made frames there are. */
  frames(): Promise<string[]>
  /** One of them, or null when it can't be had. */
  frame(name: string): Promise<string | null>
  /** Stops following the backend. */
  dispose(): void
}

/**
 * What switches others on: it is written first, and the parameters are asked for again once it is. An onboard OSD's thing
 * (`OSD1_ALTITUDE_EN`) is not: it only shows the thing, and its screen's parameters are there whether it is shown or not.
 */
export const ENABLES = /^(?!OSD\d+_\w+_EN$)\w+_(?:ENABLE|EN|MONITOR)$/u

/** No draft, no write. */
const UNTOUCHED: Edit = { draft: null, basis: undefined, write: 'idle' }

/**
 * The name of a MAV_PARAM_TYPE.
 *
 * @param type the number
 * @returns the name, or undefined for a number that is none
 */
export function typeName(type: number): string | undefined {
  return Object.keys(MAV_PARAM_TYPES).find(name => MAV_PARAM_TYPES[name] === type)
}

/**
 * The number of a type.
 *
 * @param name the type's name (INT8 … REAL32); undefined when it isn't known
 * @returns the number
 */
export function typeNumber(name = 'REAL32'): number {
  return MAV_PARAM_TYPES[name] ?? MAV_PARAM_TYPES.REAL32!
}

/**
 * The parameters as the parameter list takes them (param-metadata's ParamEntry: the type by its name; a number MAVLink does
 * not name is taken for a float, as the vehicle sends every value as one).
 *
 * @param values the values known, by name
 * @returns the entries
 */
export function listEntries(values: ReadonlyMap<string, ParamEntry>): ListEntry[] {
  return [...values.values()].map(entry => ({ name: entry.name, value: entry.value, type: typeName(entry.type) ?? 'REAL32' }))
}

/**
 * What the definitions the backend gave come to.
 *
 * @param result the backend's answer
 * @returns the definitions, or why there are none
 */
export function metadataOf(result: MetadataResult): MetadataState {
  if (result.kind === 'none') {
    return { kind: 'missing', reasonKey: result.reasonKey }
  }
  const parsed = parseMetadata(result.text)

  return parsed instanceof Map
    ? { kind: 'ready', metadata: withChips(parsed), source: result.source, version: result.version }
    : { kind: 'missing', reasonKey: 'setup.metadata.unreadable', problem: parsed.code }
}

/**
 * A map with entries changed.
 *
 * @param map the map
 * @param entries the new entries
 * @returns a new map
 */
function withEntries<V>(map: ReadonlyMap<string, V>, entries: readonly (readonly [string, V])[]): ReadonlyMap<string, V> {
  const next = new Map(map)
  entries.forEach(([key, value]) => next.set(key, value))

  return next
}

/** The refs of the store, which the parts below share. */
interface Refs {
  state: Ref<ParamsState>
  values: ShallowRef<ReadonlyMap<string, ParamEntry>>
  metadata: ShallowRef<MetadataState>
  edits: ShallowRef<ReadonlyMap<string, Edit>>
  initial: ShallowRef<Initial | null>
  defaults: ShallowRef<ReadonlyMap<string, number> | null>
  ofFile: ShallowRef<boolean>
}

/**
 * Changes the edit of a parameter.
 *
 * @param refs the refs
 * @param name the parameter
 * @param change what becomes of its edit
 */
function editOf(refs: Refs, name: string, change: (old: Edit) => Edit): void {
  refs.edits.value = withEntries(refs.edits.value, [[name, change(refs.edits.value.get(name) ?? UNTOUCHED)]])
}

/**
 * A draft, over the vehicle's value it was begun on (the basis it had, if it is a draft already). A write said before is over.
 *
 * @param old the edit
 * @param value the draft
 * @param vehicle the vehicle's value now
 * @returns the edit
 */
function drafted(old: Edit, value: number, vehicle: number | undefined): Edit {
  return { draft: value, basis: old.basis ?? vehicle, write: 'idle' }
}

/**
 * A conflict settled (param-metadata's `settled`).
 *
 * @param old the edit
 * @param choice keep the draft, or take the vehicle's value
 * @param vehicle the vehicle's value now
 * @returns the edit
 */
function settledEdit(old: Edit, choice: KeepOrTake, vehicle: number | undefined): Edit {
  return { ...settled(choice, { ...old, vehicle }), write: 'idle' }
}

/**
 * Takes values the backend says changed.
 *
 * @param refs the refs
 * @param entries the parameters
 */
function takeValues(refs: Refs, entries: readonly ParamEntry[]): void {
  refs.values.value = withEntries(refs.values.value, entries.map(e => [e.name, e] as const))
}

/**
 * Forgets everything: the link is gone, or another vehicle is there.
 *
 * @param refs the refs
 */
function forget(refs: Refs): void {
  refs.state.value = { kind: 'none' }
  refs.values.value = new Map()
  refs.edits.value = new Map()
  refs.metadata.value = { kind: 'none' }
  refs.initial.value = null
  refs.defaults.value = null
  refs.ofFile.value = false
}

/**
 * Takes the state of the list. A list that has just become complete gives the initial values: what each parameter is now.
 *
 * @param refs the refs
 * @param state the state
 */
function takeState(refs: Refs, state: ParamsState): void {
  const arrived = state.kind === 'ready' && state.complete && refs.state.value.kind !== 'ready'
  refs.state.value = state

  if (arrived) {
    refs.initial.value = initialOf(listParams(listEntries(refs.values.value)), Date.now())
  }
}

/**
 * Keeps the definitions read.
 *
 * @param refs the refs
 * @param state what they are
 */
function setMetadata(refs: Refs, state: MetadataState): void {
  refs.metadata.value = state
}

/**
 * Reads the definitions, once per connection: when the list is ready and they have not been asked for.
 *
 * @param client the backend client
 * @param refs the refs
 */
async function readMetadata(client: BackendClient, refs: Refs): Promise<void> {
  if (refs.state.value.kind !== 'ready' || refs.metadata.value.kind !== 'none') {
    return
  }
  refs.metadata.value = { kind: 'loading' }
  const result = await client.request('params.metadata')
  setMetadata(refs, metadataOf(result))
}

/**
 * Reads the definitions again, when there were none.
 *
 * @param client the backend client
 * @param refs the refs
 */
async function describeAgain(client: BackendClient, refs: Refs): Promise<void> {
  if (refs.metadata.value.kind === 'missing') {
    refs.metadata.value = { kind: 'none' }
    await readMetadata(client, refs)
  }
}

/**
 * Keeps the firmware defaults.
 *
 * @param refs the refs
 * @param defaults the defaults the backend gave, or null
 */
function setDefaults(refs: Refs, defaults: readonly ParamDefault[] | null): void {
  refs.defaults.value = defaults === null ? null : new Map(defaults.map(d => [d.name, d.value]))
}

/**
 * Reads the firmware defaults the vehicle sent with the list, once it is there.
 *
 * @param client the backend client
 * @param refs the refs
 */
async function readDefaults(client: BackendClient, refs: Refs): Promise<void> {
  if (refs.state.value.kind !== 'ready') {
    return
  }
  setDefaults(refs, await client.request('params.defaults'))
}

/**
 * What follows a list that is there: its definitions (once per connection) and its defaults.
 *
 * @param client the backend client
 * @param refs the refs
 */
async function afterList(client: BackendClient, refs: Refs): Promise<void> {
  await Promise.all([readMetadata(client, refs), readDefaults(client, refs)])
}

/**
 * The end of a write: what the vehicle took, or why not.
 *
 * @param refs the refs
 * @param name the parameter
 * @param outcome how the write ended
 */
function written(refs: Refs, name: string, outcome: ParamSetOutcome): void {
  if (outcome.ok) {
    const known = refs.values.value.get(name)
    takeValues(refs, known === undefined ? [] : [{ ...known, value: outcome.value }])
    editOf(refs, name, () => ({ draft: null, basis: undefined, write: 'verified' }))

    return
  }
  const rejection = { key: outcome.reasonKey, params: outcome.reasonParams ?? {} }
  editOf(refs, name, old => ({ ...old, write: 'rejected', rejection }))
}

/**
 * Writes the draft of a parameter.
 *
 * @param client the backend client
 * @param refs the refs
 * @param name the parameter
 * @returns how it ended, or null when there was no draft
 */
async function writeOne(client: BackendClient, refs: Refs, name: string): Promise<ParamSetOutcome | null> {
  const draft = refs.edits.value.get(name)?.draft ?? null
  if (draft === null) {
    return null
  }
  editOf(refs, name, old => ({ draft: old.draft, basis: old.basis, write: 'writing' }))
  const outcome = await client.request('params.set', { name, value: draft })
  written(refs, name, outcome)

  return outcome
}

/**
 * Writes drafts one after the other (the vehicle answers one PARAM_SET at a time).
 *
 * @param client the backend client
 * @param refs the refs
 * @param names the parameters
 */
async function writeEach(client: BackendClient, refs: Refs, names: readonly string[]): Promise<void> {
  const [first, ...rest] = names
  if (first === undefined) {
    return
  }
  await writeOne(client, refs, first)
  await writeEach(client, refs, rest)
}

/**
 * Parameters in the order they are written: those that switch others on first.
 *
 * @param names the parameters
 * @returns them in order
 */
function enablesFirst(names: readonly string[]): string[] {
  return [...names].sort((a, b) => Number(ENABLES.test(b)) - Number(ENABLES.test(a)))
}

/**
 * Fills the refs with what the backend knows now, and reads the definitions when the list is there already.
 *
 * @param client the backend client
 * @param refs the refs
 */
async function catchUp(client: BackendClient, refs: Refs): Promise<void> {
  const [state, list] = await Promise.all([client.request('params.state'), client.request('params.list')])
  takeValues(refs, list)
  takeState(refs, state)
  await afterList(client, refs)
}

/**
 * Follows the backend's events.
 *
 * @param client the backend client
 * @param refs the refs
 * @returns the functions that stop following
 */
function follow(client: BackendClient, refs: Refs): (() => void)[] {
  return [
    client.on('link.state', (link: LinkState) => {
      // A lost link is still this vehicle's: the list and the drafts stay for when it is heard again.
      if (link.kind !== 'connected' && link.kind !== 'lost') {
        forget(refs)
      }
    }),
    client.on('params.state', state => {
      takeState(refs, state)
      void afterList(client, refs)
    }),
    client.on('params.changed', entries => takeValues(refs, entries)),
  ]
}

/**
 * Takes the list of a file.
 *
 * @param refs the refs
 * @param entries the parameters
 */
function openFile(refs: Refs, entries: readonly ParamEntry[]): void {
  forget(refs)
  refs.ofFile.value = true
  takeValues(refs, entries)
}

/**
 * Changes a parameter: a draft, or a file's at once.
 *
 * @param refs the refs
 * @param name the parameter
 * @param value its new value
 */
function changeTo(refs: Refs, name: string, value: number): void {
  const known = refs.values.value.get(name)

  if (refs.ofFile.value) {
    takeValues(refs, known === undefined ? [] : [{ ...known, value }])
  } else {
    editOf(refs, name, old => drafted(old, value, known?.value))
  }
}

/**
 * The questions a field asks of the store.
 *
 * @param refs the refs
 * @returns them
 */
function readers(refs: Refs): Pick<ParamStore, 'has' | 'facts' | 'rejection' | 'typeOf' | 'meta' | 'drafted'> {
  const edit = (name: string): Edit => refs.edits.value.get(name) ?? UNTOUCHED
  const metadata = (): Metadata | undefined => (refs.metadata.value.kind === 'ready' ? refs.metadata.value.metadata : undefined)

  return {
    has: name => refs.values.value.has(name),
    facts: name => {
      const { draft, basis, write } = edit(name)

      return { vehicle: refs.values.value.get(name)?.value, draft, basis, write }
    },
    rejection: name => edit(name).rejection,
    typeOf: name => typeName(refs.values.value.get(name)?.type ?? 0),
    meta: name => metadata()?.get(name),
    drafted: () => [...refs.edits.value].filter(([, e]) => e.draft !== null).map(([name]) => name).sort(),
  }
}

/**
 * What the store only passes on to the backend, and the definitions read again.
 *
 * @param client the backend client
 * @param refs the refs
 * @returns it
 */
function asks(client: BackendClient, refs: Refs): Pick<ParamStore, 'describe' | 'refresh' | 'frames' | 'frame'> {
  return {
    describe: () => describeAgain(client, refs),
    refresh: names => client.request('params.read', { names }),
    frames: () => client.request('params.frames'),
    frame: name => client.request('params.frame', { name }),
  }
}

/**
 * Forgets the parameters and reads those of another vehicle, when another one is selected.
 *
 * @param client the backend client
 * @param refs the refs
 * @param selected the selected vehicle's system id
 * @returns a function that stops following the selection
 */
function followSelection(client: BackendClient, refs: Refs, selected: Readonly<Ref<number | null>>): () => void {
  return watch(selected, system => {
    if (system !== null) {
      forget(refs)
      void catchUp(client, refs)
    }
  })
}

/**
 * The store over a backend client: it asks for what is known now, then follows the events and the selected vehicle.
 *
 * @param client the backend client
 * @param selected the selected vehicle's system id (none: the store follows whatever the backend says)
 * @returns the store
 */
export function createParamStore(client: BackendClient, selected?: Readonly<Ref<number | null>>): ParamStore {
  const refs: Refs = {
    state: ref<ParamsState>({ kind: 'none' }),
    values: shallowRef<ReadonlyMap<string, ParamEntry>>(new Map()),
    metadata: shallowRef<MetadataState>({ kind: 'none' }),
    edits: shallowRef<ReadonlyMap<string, Edit>>(new Map()),
    initial: shallowRef<Initial | null>(null),
    defaults: shallowRef<ReadonlyMap<string, number> | null>(null),
    ofFile: shallowRef(false),
  }
  const off = [...follow(client, refs), ...selected === undefined ? [] : [followSelection(client, refs, selected)]]
  void catchUp(client, refs)

  return {
    ...refs, ...readers(refs), openFile: entries => openFile(refs, entries),
    download: async () => {
      takeState(refs, await client.request('params.download'))
      await afterList(client, refs)

      return refs.state.value
    },
    ...asks(client, refs),
    draft: (name, value) => changeTo(refs, name, value),
    discard: name => editOf(refs, name, () => UNTOUCHED),
    settle: (name, choice) => editOf(refs, name, old => settledEdit(old, choice, refs.values.value.get(name)?.value)),
    write: name => writeOne(client, refs, name),
    writeAll: () => writeEach(client, refs, enablesFirst(readers(refs).drafted())),
    dispose: () => off.forEach(f => f()),
  }
}

/** The parameter store: what makes and provides it, what injects it, and its key. */
export const [provideParams, useParams, PARAMS] = injectable('parameter store', createParamStore)
