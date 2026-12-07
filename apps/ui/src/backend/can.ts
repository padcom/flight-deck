// The vehicle's DroneCAN nodes, as the UI has them: the nodes of the bus that is followed, and the parameters of the one chosen.
import type {
  CanLog, CanMessage, CanNode, CanParam, CanParamsResult, CanState, ControlOutcome, ToolPort,
} from '@flight-deck/contract'
import { type ComputedRef, type ShallowRef, computed, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** The nodes. */
export interface CanStore {
  /** The bus to follow. */
  bus: ShallowRef<number>
  /** Whether the bus is the vehicle's, or an adapter's. */
  via: ShallowRef<'vehicle' | 'adapter'>
  /** The adapter's port. */
  adapter: ShallowRef<ToolPort>
  /** What nodes logged, the last first. */
  logs: ShallowRef<readonly CanLog[]>
  /** Whether what is said on the bus is looked at. */
  looking: ShallowRef<boolean>
  /** What is said. */
  messages: ShallowRef<readonly CanMessage[]>
  /** Looks at what is said, or no more. */
  look(on: boolean): Promise<ControlOutcome>
  /** The bus that is followed, or null for none. */
  on: ShallowRef<number | null>
  /** Its nodes. */
  nodes: ShallowRef<readonly CanNode[]>
  /** The node chosen, or null for none. */
  node: ShallowRef<number | null>
  /** Its parameters as they were read; null until then. */
  params: ShallowRef<readonly CanParam[] | null>
  /** The values typed, by name. */
  typed: ShallowRef<ReadonlyMap<string, CanParam['value']>>
  /** The parameters whose values typed differ. */
  changed: ComputedRef<CanParam[]>
  /** The node whose firmware is replaced, and how far that is. */
  updating: ShallowRef<CanState['update']>
  /** Whether a node is being talked to. */
  busy: ShallowRef<boolean>
  /** Chooses a node. */
  choose(node: number): void
  /** Types a value. */
  type(name: string, value: CanParam['value']): void
  /** Follows the bus. */
  start(): Promise<ControlOutcome>
  /** Follows it no more. */
  stop(): Promise<ControlOutcome>
  /** Reads the node's parameters. */
  read(): Promise<CanParamsResult>
  /** Writes the ones that differ. */
  write(): Promise<ControlOutcome>
  /** Restarts the node. */
  restart(): Promise<ControlOutcome>
  /** Replaces its firmware by ArduPilot's for it. */
  updateOnline(): Promise<ControlOutcome>
  /** Replaces its firmware. */
  update(data: Uint8Array): Promise<ControlOutcome>
}

/**
 * The state of the store.
 *
 * @returns it
 */
function refs() {
  return {
    bus: shallowRef(1), on: shallowRef<number | null>(null), nodes: shallowRef<readonly CanNode[]>([]),
    node: shallowRef<number | null>(null), params: shallowRef<readonly CanParam[] | null>(null),
    typed: shallowRef<ReadonlyMap<string, CanParam['value']>>(new Map()), busy: shallowRef(false),
    updating: shallowRef<CanState['update']>(),
    via: shallowRef<'vehicle' | 'adapter'>('vehicle'), adapter: shallowRef({ path: '', baud: 115_200 }),
    logs: shallowRef<readonly CanLog[]>([]), looking: shallowRef(false), messages: shallowRef<readonly CanMessage[]>([]),
  }
}

/**
 * Does something while a node is said to be talked to.
 *
 * @param busy says so
 * @param work what is done
 * @returns what comes of it
 */
async function whileBusy<T>(busy: ShallowRef<boolean>, work: () => Promise<T>): Promise<T> {
  busy.value = true

  try {
    return await work()
  } finally {
    busy.value = false
  }
}

/**
 * Begins something.
 *
 * @param begin begins it
 * @param failed hears that it did not begin
 */
async function begun(begin: () => Promise<ControlOutcome>, failed: (outcome: ControlOutcome) => void): Promise<void> {
  try {
    const outcome = await begin()
    if (!outcome.ok) {
      failed(outcome)
    }
  } catch (error) {
    failed({ ok: false, reasonKey: 'can.reason.failed', reasonParams: { why: String(error) } })
  }
}

/**
 * Waits for an update of a node, which is told by itself when it is over: that takes longer than an answer may.
 *
 * @param client the client
 * @param begin begins it
 * @returns how it went
 */
function updated(client: ToolClient, begin: () => Promise<ControlOutcome>): Promise<ControlOutcome> {
  return new Promise(resolve => {
    const off = client.on('can.updated', outcome => {
      off()
      resolve(outcome)
    })
    void begun(begin, outcome => {
      off()
      resolve(outcome)
    })
  })
}

/** How much of what nodes log is kept. */
const LOGS = 200

/**
 * Follows what is said on the bus.
 *
 * @param client the client
 * @param state the refs
 * @returns what stops that
 */
function followSaid(client: ToolClient, state: ReturnType<typeof refs>): (() => void)[] {
  return [
    client.on('can.log', log => {
      state.logs.value = [log, ...state.logs.value].slice(0, LOGS)
    }),
    client.on('can.messages', messages => {
      state.messages.value = messages
    }),
  ]
}

/**
 * Looks at what is said on the bus, or no more.
 *
 * @param client the client
 * @param state the refs
 * @param on whether
 * @returns how it went
 */
function look(client: ToolClient, state: ReturnType<typeof refs>, on: boolean): Promise<ControlOutcome> {
  state.looking.value = on
  state.messages.value = []

  return client.request('can.look', { on })
}

/**
 * What the store does with the node chosen.
 *
 * @param client the client
 * @param state the state
 * @param changed the parameters that differ
 * @returns it
 */
function nodeActions(
  client: ToolClient, state: ReturnType<typeof refs>, changed: ComputedRef<CanParam[]>,
): Pick<CanStore, 'read' | 'write' | 'restart' | 'update' | 'updateOnline'> {
  const { node, params, typed, busy } = state
  const during = <T>(work: (id: number) => Promise<T>): Promise<T> => whileBusy(busy, () => work(node.value!))
  const load = async (id: number): Promise<CanParamsResult> => {
    const result = await client.request('can.params', { node: id })
    if (node.value === id) {
      params.value = result.ok ? result.params : null
      typed.value = new Map()
    }

    return result
  }

  const write = async (id: number): Promise<ControlOutcome> => {
    const outcome = await client.request('can.write', { node: id, params: changed.value })
    // A refusal too may come after some were written: what the node has now is read again.
    await load(id)

    return outcome
  }

  return {
    read: () => during(load),
    write: () => during(write),
    restart: () => during(id => client.request('can.restart', { node: id })),
    update: data => during(id => updated(client, () => client.request('can.update', { node: id, data }))),
    updateOnline: () => during(id => updated(client, () => client.request('can.updateOnline', { node: id }))),
  }
}

/**
 * Follows the bus.
 *
 * @param client the client
 * @param state the refs
 * @returns how it went
 */
function start(client: ToolClient, state: ReturnType<typeof refs>): Promise<ControlOutcome> {
  const { bus, via, adapter, logs } = state
  logs.value = []

  return client.request('can.start', { bus: bus.value, adapter: via.value === 'adapter' ? adapter.value : undefined })
}

/**
 * The nodes over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createCanStore(client: ToolClient, offs: (() => void)[]): CanStore {
  const state = refs()
  const { on, nodes, node, params, typed } = state
  const changed = computed(() => (params.value ?? []).flatMap(p => {
    const value = typed.value.get(p.name) ?? p.value

    return value === p.value ? [] : [{ ...p, value }]
  }))
  const choose = (id: number | null): void => {
    node.value = id
    params.value = null
    typed.value = new Map()
  }
  offs.push(...followSaid(client, state), client.on('can.state', now => {
    on.value = now.bus
    nodes.value = now.nodes
    state.updating.value = now.update

    if (node.value !== null && !now.nodes.some(n => n.id === node.value)) {
      choose(null)
    }
  }))

  return {
    ...state, changed, choose, ...nodeActions(client, state, changed),
    type: (name, value) => {
      typed.value = new Map([...typed.value, [name, value]])
    },
    look: yes => look(client, state, yes), start: () => start(client, state),
    stop: () => client.request('can.stop'),
  }
}
