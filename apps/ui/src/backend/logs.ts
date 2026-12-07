// Logs as the UI has them: the one that is open, its graphs, and those on the vehicle.
import type {
  ControlOutcome, FtpData, LogExport, LogFormat, LogProgress, LogSpectrogram, LogSpectrum, LogWords, OpenLog, VehicleLog,
} from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** The axis of a graph: one on either side, whatever its unit. */
export type Axis = 'left' | 'right'

/** A graph of the log. */
export interface Graph {
  /** What it is of. */
  expression: string
  /** When each point is (s). */
  time: Float64Array
  /** The points. */
  values: Float64Array
}

/** A stretch of time (s). */
export interface Stretch {
  /** Its beginning. */
  from: number
  /** Its end. */
  to: number
}

/** The logs. */
export interface LogStore {
  /** The log that is open, or null. */
  log: ShallowRef<OpenLog | null>
  /** What its fields mean. */
  words: ShallowRef<LogWords>
  /** Whether one is being read. */
  opening: ShallowRef<boolean>
  /** Its graphs. */
  graphs: ShallowRef<readonly Graph[]>
  /** The graphs that have an axis chosen for them. */
  axes: ShallowRef<ReadonlyMap<string, Axis>>
  /** The ready-made graph they are of ('' for none). */
  ready: ShallowRef<string>
  /** The time that is shown, or null for all of it. */
  shown: ShallowRef<Stretch | null>
  /** The logs on the vehicle, or null until they were listed. */
  there: ShallowRef<readonly VehicleLog[] | null>
  /** Those of them that are ticked, to be saved together. */
  ticked: ShallowRef<readonly number[]>
  /** How far a download is, or null. */
  progress: ShallowRef<LogProgress | null>
  /** Whether something is being done with the logs on the vehicle. */
  busy: ShallowRef<boolean>
  /** Opens a log. */
  open(name: string, data: Uint8Array): Promise<ControlOutcome>
  /** Closes it. */
  close(): Promise<ControlOutcome>
  /** Adds a graph. */
  plot(expression: string): Promise<ControlOutcome>
  /** Graphs a ready-made graph's expressions, in place of those that were. */
  plotAll(name: string, expressions: readonly string[]): Promise<ControlOutcome>
  /** Shows a stretch of time, or all of it. */
  show(stretch: Stretch | null): Promise<void>
  /** How strong each frequency is in an expression, in the time that is shown. */
  spectrum(expression: string, size: number): Promise<LogSpectrum>
  /** The same, from time to time. */
  spectrogram(expression: string, size: number): Promise<LogSpectrogram>
  /** Rows of a table. */
  rows(table: string, from: number, count: number): Promise<string[][]>
  /** The log for other programs. */
  export(what: LogExport): Promise<FtpData>
  /** A log's file as another kind of file. */
  convert(name: string, data: Uint8Array, to: LogFormat): Promise<FtpData>
  /** The folder a log's file belongs in, or null when it is no log. */
  folderOf(name: string, data: Uint8Array): Promise<string | null>
  /** The files inside a log's file. */
  inside(data: Uint8Array): Promise<{ name: string, data: Uint8Array }[]>
  /** A log without where it was flown. */
  anonymize(name: string, data: Uint8Array): Promise<FtpData>
  /** Lists the logs on the vehicle. */
  list(): Promise<ControlOutcome>
  /** Downloads one. */
  download(log: VehicleLog): Promise<FtpData>
  /** Erases them all. */
  erase(): Promise<ControlOutcome>
  /** Stops what is done with them. */
  stop(): Promise<ControlOutcome>
}

/** The parts that hold something. */
type State = Pick<LogStore,
  'log' | 'words' | 'opening' | 'graphs' | 'axes' | 'ready' | 'shown' | 'there' | 'ticked' | 'progress' | 'busy'>

/** The parts that do something. */
type Here = Pick<LogStore, 'open' | 'close' | 'plot' | 'plotAll' | 'show' | 'spectrum' | 'spectrogram' | keyof Files>

/** The parts that have files and rows made. */
type Files = Pick<LogStore, 'rows' | 'export' | 'anonymize' | 'convert' | 'folderOf' | 'inside'>

/**
 * What says that something is being done while it is.
 *
 * @param flag says so
 * @returns it
 */
function during(flag: ShallowRef<boolean>): <T>(work: () => Promise<T>) => Promise<T> {
  return async work => {
    flag.value = true

    try {
      return await work()
    } finally {
      flag.value = false
    }
  }
}

/**
 * The stretch of time to ask for: that shown, or all.
 *
 * @param state the state
 * @returns the stretch
 */
function stretchOf(state: State): Stretch {
  return state.shown.value ?? { from: 0, to: state.log.value?.seconds ?? 0 }
}

/**
 * What shows a stretch of time.
 *
 * @param client the client
 * @param state the state
 * @returns it
 */
function shower(client: ToolClient, state: State): LogStore['show'] {
  return async stretch => {
    state.shown.value = stretch
    const asked = state.graphs.value
    const graphs = await Promise.all(asked.map(async graph => {
      const result = await client.request('log.graph', { expression: graph.expression, ...stretchOf(state) })

      return result.ok ? { expression: graph.expression, time: result.time, values: result.values } : graph
    }))

    if (state.shown.value === stretch && state.graphs.value === asked) {
      state.graphs.value = graphs
    }
  }
}

/**
 * What adds a graph.
 *
 * @param client the client
 * @param state the state
 * @returns it
 */
function plotter(client: ToolClient, state: State): LogStore['plot'] {
  return async expression => {
    const result = await client.request('log.graph', { expression, ...stretchOf(state) })
    if (!result.ok) {
      return result
    }
    const others = state.graphs.value.filter(graph => graph.expression !== expression)
    state.graphs.value = [...others, { expression, time: result.time, values: result.values }]

    return { ok: true }
  }
}

/**
 * What graphs a ready-made graph.
 *
 * @param client the client
 * @param state the state
 * @returns it
 */
function allPlotter(client: ToolClient, state: State): LogStore['plotAll'] {
  return async (name, expressions) => {
    const stretch = stretchOf(state)
    const of = state.log.value
    const results = await Promise.all(expressions.map(async expression => ({
      expression, result: await client.request('log.graph', { expression, ...stretch }),
    })))
    const failed = results.map(one => one.result).find(result => !result.ok)
    if (failed !== undefined) {
      return failed as ControlOutcome
    }
    if (state.log.value === of) {
      state.graphs.value = results.flatMap(({ expression, result }) => (
        result.ok ? [{ expression, time: result.time, values: result.values }] : []))
      state.ready.value = name
    }

    return { ok: true }
  }
}

/**
 * What asks for spectra.
 *
 * @param client the client
 * @param state the refs
 * @returns it
 */
function spectra(client: ToolClient, state: State): Pick<LogStore, 'spectrogram' | 'spectrum'> {
  return {
    spectrum: (expression, size) => client.request('log.spectrum', { expression, size, ...stretchOf(state) }),
    spectrogram: (expression, size) => client.request('log.spectrogram', { expression, size, ...stretchOf(state) }),
  }
}

/**
 * Asks what the fields of the open log mean.
 *
 * @param client the client
 * @param state the refs
 */
async function describe(client: ToolClient, state: State): Promise<void> {
  state.words.value = {}
  state.words.value = await client.request('log.describe')
}

/**
 * What has files and rows made of logs.
 *
 * @param client the client
 * @returns it
 */
function fileMakers(client: ToolClient): Files {
  return {
    rows: (table, from, count) => client.request('log.rows', { table, from, count }),
    export: what => client.request('log.export', what),
    convert: (name, data, to) => client.request('log.convert', { name, data, to }),
    folderOf: (name, data) => client.request('log.folder', { name, data }),
    inside: data => client.request('log.inside', { data }),
    anonymize: (name, data) => client.request('log.anonymize', { name, data }),
  }
}

/**
 * What is done with the log that is open.
 *
 * @param client the client
 * @param state the state
 * @returns it
 */
function here(client: ToolClient, state: State): Here {
  const clear = (): void => {
    state.graphs.value = []
    state.ready.value = ''
    state.shown.value = null
  }

  return {
    open: (name, data) => during(state.opening)(async () => {
      const result = await client.request('log.open', { name, data })
      if (!result.ok) {
        return result
      }
      clear()
      state.log.value = result.log
      void describe(client, state)

      return { ok: true }
    }),
    close: () => {
      clear()
      state.log.value = null

      return client.request('log.close')
    },
    plot: plotter(client, state),
    plotAll: allPlotter(client, state),
    show: shower(client, state),
    ...spectra(client, state),
    ...fileMakers(client),
  }
}

/**
 * The state at first.
 *
 * @returns the state
 */
function emptyState(): State {
  return {
    log: shallowRef(null), words: shallowRef({}), opening: shallowRef(false), graphs: shallowRef([]), axes: shallowRef(new Map()),
    ready: shallowRef(''), shown: shallowRef(null),
    there: shallowRef(null), ticked: shallowRef([]), progress: shallowRef(null), busy: shallowRef(false),
  }
}

/**
 * The logs over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createLogStore(client: ToolClient, offs: (() => void)[]): LogStore {
  const state = emptyState()
  const busy = during(state.busy)
  const list = async (): Promise<ControlOutcome> => {
    const result = await client.request('logs.list')
    if (!result.ok) {
      return result
    }
    state.there.value = result.logs
    state.ticked.value = []

    return { ok: true }
  }
  offs.push(client.on('logs.progress', now => {
    state.progress.value = now
  }))

  return {
    ...state, ...here(client, state),
    list: () => busy(list),
    download: ({ id, size }) => busy(() => client.request('logs.download', { id, size })),
    erase: () => busy(async () => {
      const outcome = await client.request('logs.erase')

      return outcome.ok ? list() : outcome
    }),
    stop: () => client.request('logs.stop'),
  }
}
