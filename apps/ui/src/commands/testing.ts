// A context for the catalogue's tests: a vehicle store with refs the test sets and requests that are noted and answered with
// an outcome the test chooses, toasts that are kept, and words that are their keys with their parameters.
import type {
  ControlOutcome, LinkState, LinkTarget, ParamEntry, ParamsState, SerialPortInfo, VehicleMessage, VehicleState,
} from '@flight-deck/contract'
import { CommandRegistry, type Confirmation } from '@flight-deck/commands'
import type { ToastInput } from '@flight-deck/design'
import { type PaletteToggle, createPaletteState } from '@flight-deck/ui-commands'
import { ref, shallowRef } from 'vue'
import type { Edit, MetadataState, ParamStore } from '../backend/params'
import { type VehicleStore, unknownVehicle } from '../backend/vehicle'
import type { FlightContext, Screen } from './context'
import { registerCatalogue } from './index'

/** What the test context gives the test besides the context. */
export interface TestContext extends FlightContext {
  /** The requests made, with their parameter. */
  calls: { name: string, param?: unknown }[]
  /** The toasts pushed. */
  pushed: ToastInput[]
  /** What the vehicle's requests answer. */
  outcome: { value: ControlOutcome }
  /** What a connect answers. */
  linkAfter: { value: LinkState }
  /** The serial ports the backend lists. */
  serialPorts: { value: SerialPortInfo[] }
  /** The parameters with a draft. */
  drafts: string[]
}

/**
 * A parameter store whose requests are noted: nothing known, the drafts the test lists.
 *
 * @param calls where the requests are noted
 * @param drafts the parameters with a draft
 * @returns the store
 */
function testParams(calls: TestContext['calls'], drafts: string[]): ParamStore {
  const note = (name: string) => () => {
    calls.push({ name })
  }

  return {
    state: ref<ParamsState>({ kind: 'none' }),
    values: shallowRef<ReadonlyMap<string, ParamEntry>>(new Map()),
    metadata: shallowRef<MetadataState>({ kind: 'none' }),
    edits: shallowRef<ReadonlyMap<string, Edit>>(new Map()),
    has: () => false,
    facts: () => ({ vehicle: undefined, draft: null, basis: undefined, write: 'idle' }),
    rejection: () => undefined,
    typeOf: () => undefined,
    meta: () => undefined,
    drafted: () => [...drafts],
    download: () => {
      note('download')()

      return Promise.resolve({ kind: 'ready', count: 0, complete: true, source: 'list' })
    },
    draft: note('draft'),
    settle: note('settle'),
    write: () => Promise.resolve(null),
    writeAll: () => Promise.resolve(note('writeAll')()),
    dispose: () => undefined,
  }
}

/**
 * The state of a vehicle that is heard from.
 *
 * @param armed whether it is armed
 * @param mode its mode number
 * @returns the state
 */
export function heard(armed: boolean, mode = 0): VehicleState {
  const heartbeat = { type: 2, autopilot: 3, mode, modeName: `MODE ${mode}`, armed, systemStatus: 4, at: 0 }

  return { ...unknownVehicle(), heartbeat }
}

/** Notes a request and answers it. */
type Requester = <T>(name: string, answer: () => T) => (param?: unknown) => Promise<T>

/**
 * A vehicle store, disconnected, whose requests are noted and answered as the test chooses.
 *
 * @param request notes a request and answers it
 * @param answers what the requests answer
 * @returns the store
 */
function testVehicle(request: Requester, answers: Pick<TestContext, 'outcome' | 'linkAfter' | 'serialPorts'>): VehicleStore {
  const { outcome, linkAfter, serialPorts } = answers

  return {
    link: ref<LinkState>({ kind: 'disconnected' }),
    state: shallowRef(unknownVehicle()),
    messages: shallowRef<readonly VehicleMessage[]>([]),
    connect: request('connect', () => linkAfter.value) as (target: LinkTarget) => Promise<LinkState>,
    disconnect: request('disconnect', (): LinkState => ({ kind: 'disconnected' })),
    ports: request('ports', () => serialPorts.value),
    arm: request('arm', () => outcome.value),
    disarm: request('disarm', () => outcome.value),
    setMode: request('setMode', () => outcome.value),
    takeoff: request('takeoff', () => outcome.value),
    dispose: () => undefined,
  }
}

/**
 * The test context: disconnected, nothing known.
 *
 * @returns the context
 */
export function testContext(): TestContext {
  const calls: TestContext['calls'] = []
  const outcome = { value: { ok: true } as ControlOutcome }
  const linkAfter = { value: { kind: 'connected', target: { kind: 'sim' }, system: 1 } as LinkState }
  const serialPorts = { value: [] as SerialPortInfo[] }
  const request: Requester = <T>(name: string, answer: () => T) => (param?: unknown): Promise<T> => {
    calls.push(param === undefined ? { name } : { name, param })

    return Promise.resolve(answer())
  }
  const vehicle = testVehicle(request, { outcome, linkAfter, serialPorts })
  const pushed: ToastInput[] = []
  const drafts: string[] = []
  const params = testParams(calls, drafts)
  const screen = ref<Screen>('flight')
  const page = ref<string | null>(null)
  const say = (key: string, words?: Record<string, unknown>) => (words === undefined ? key : `${key} ${JSON.stringify(words)}`)

  return {
    vehicle, params, screen, page, toasts: { push: toast => pushed.push(toast) }, say, calls, pushed, outcome, linkAfter, drafts,
    serialPorts,
  }
}

/**
 * Makes the test context connected to a vehicle in a state.
 *
 * @param ctx the context
 * @param state the vehicle's state
 */
export function connectTo(ctx: TestContext, state: VehicleState): void {
  ctx.vehicle.link.value = { kind: 'connected', target: { kind: 'sim' }, system: 1 }
  ctx.vehicle.state.value = state
}

/** A registry of the whole catalogue over a test context, and the questions it asked. */
export interface TestRegistry {
  /** The registry. */
  registry: CommandRegistry<FlightContext>
  /** The confirmations asked. */
  asked: Confirmation[]
  /** The palette's state. */
  palette: PaletteToggle
}

/**
 * The catalogue in a registry whose confirmations are answered `answer` and whose dialogs are cancelled.
 *
 * @param ctx the context
 * @param answer the answer to every confirmation
 * @returns the registry
 */
export function testRegistry(ctx: FlightContext, answer = true): TestRegistry {
  const asked: Confirmation[] = []
  const registry = new CommandRegistry<FlightContext>({
    context: () => ctx,
    confirm: question => {
      asked.push(question)

      return Promise.resolve(answer)
    },
    ask: () => Promise.resolve(null),
  })
  const palette = createPaletteState()
  registerCatalogue(registry, palette)

  return { registry, asked, palette }
}
