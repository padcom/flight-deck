// A context for the catalogue's tests: a vehicle store with refs the test sets and requests that are noted and answered with
// an outcome the test chooses, toasts that are kept, and words that are their keys with their parameters.
import type {
  ControlOutcome, LinkState, LinkTarget, MissionReadOutcome, ParamEntry, ParamsState, SerialPortInfo, VehicleInfo,
  VehicleMessage, VehicleState,
} from '@flight-deck/contract'
import { CommandRegistry, type Confirmation } from '@flight-deck/commands'
import type { ToastInput } from '@flight-deck/design'
import type { Initial } from '@flight-deck/param-metadata'
import { type PaletteToggle, createPaletteState } from '@flight-deck/ui-commands'
import { ref, shallowRef } from 'vue'
import { ACCEL_IDLE, COMPASS_IDLE, type CalibrationStore } from '../backend/calibration'
import type { Edit, MetadataState, ParamStore } from '../backend/params'
import { type ToolsStore, createToolsStore } from '../backend/tools'
import { type VehicleStore, unknownVehicle } from '../backend/vehicle'
import { createParamListState } from '../config/paramList'
import { FIRMWARE_IDLE, type FirmwareStore } from '../backend/firmware'
import { RADIO_IDLE } from '../config/radioCal'
import type { FileAccess } from '../files'
import { createDockState } from '../flight/dock'
import { createArming } from '../flight/arming'
import { createPreflightList } from '../flight/preflightList'
import { createQuickState } from '../flight/quick'
import { createActionsLayout } from '../flight/actionsLayout'
import type { SettingsStorage } from '../settings'
import { type UpdateStore, createUpdates } from '../updates'
import { createLayers } from '../map/layers'
import { createOwnCameras } from '../plan/cameras'
import { createPoints } from '../flight/points'
import { createWarnings } from '../flight/warnings'
import { createTiles } from '../map/tiles'
import { createPreferences } from '../preferences'
import { createShortcuts } from '../shortcuts'
import { createAreasState } from '../plan/areas'
import { createPatterns } from '../plan/patterns'
import { createPlanState } from '../plan/state'
import { type MissionStore, NOT_HELD } from '../backend/mission'
import type { FlightContext } from './context'
import { createWizard } from '../wizard/state'
import { type Navigation, SCREENS, type Screen, type ScreenComponent, createScreens, navigationOf } from '../navigation'
import { createMemoryHistory } from 'vue-router'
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
  /** The files saved. */
  saved: { name: string, text: string }[]
  /** The text of the file the user chooses when one is opened (null: none). */
  chosenFile: { value: string | null }
  /** The file of any kind the test chooses. */
  chosenBytes: { value: { name: string, data: Uint8Array } | null }
  /** The files chosen together. */
  chosenMany: File[]
  /** What the window's storage holds. */
  stored: Record<string, string>
}

/**
 * Files that are kept, and a file the test chooses.
 *
 * @param saved where saved files are kept
 * @param chosen the text of the file chosen
 * @param bytes the file of any kind chosen
 * @param many the files chosen together
 * @returns the access
 */
function testFiles(
  saved: TestContext['saved'], chosen: TestContext['chosenFile'], bytes: TestContext['chosenBytes'], many: File[],
): FileAccess {
  return {
    save: (name, text) => {
      saved.push({ name, text })
    },
    saveBytes: (name, data) => {
      saved.push({ name, text: new TextDecoder().decode(data) })
    },
    folder: () => Promise.resolve({
      save: (name, data) => {
        saved.push({ name, text: new TextDecoder().decode(data) })

        return Promise.resolve()
      },
      savePieces: (name, pieces) => {
        saved.push({ name, text: pieces.map(({ at }) => at).join() })

        return Promise.resolve()
      },
    }),
    open: () => Promise.resolve(chosen.value),
    openBytes: () => Promise.resolve(bytes.value),
    openMany: () => Promise.resolve([
      ...many, ...bytes.value ? [new File([Uint8Array.from(bytes.value.data)], bytes.value.name)] : [],
    ]),
  }
}

/** The files of frames. */
const FRAMES: Pick<ParamStore, 'frames' | 'frame' | 'refresh'> = {
  refresh: (names: readonly string[]) => Promise.resolve(names.length),
  frames: () => Promise.resolve(['Frame.param']), frame: name => Promise.resolve(name === 'Frame.param' ? 'X,1' : null),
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
    initial: shallowRef<Initial | null>(null),
    defaults: shallowRef<ReadonlyMap<string, number> | null>(null),
    ofFile: shallowRef(false),
    openFile: entries => calls.push({ name: 'openFile', param: entries }),
    facts: () => ({ vehicle: undefined, draft: null, basis: undefined, write: 'idle' }),
    rejection: () => undefined,
    typeOf: () => undefined,
    meta: () => undefined, has: () => false,
    drafted: () => [...drafts],
    download: () => {
      note('download')()

      return Promise.resolve({ kind: 'ready', count: 0, complete: true, source: 'list' })
    },
    draft: note('draft'), discard: note('discard'),
    settle: note('settle'),
    write: () => Promise.resolve(null),
    writeAll: () => Promise.resolve(note('writeAll')()),
    describe: () => Promise.resolve(note('describe')()),
    ...FRAMES, dispose: () => undefined,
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
    vehicles: shallowRef<readonly VehicleInfo[]>([]),
    selected: ref<number | null>(null),
    state: shallowRef(unknownVehicle()),
    messages: shallowRef<readonly VehicleMessage[]>([]),
    connect: request('connect', () => linkAfter.value) as (target: LinkTarget) => Promise<LinkState>,
    disconnect: request('disconnect', (): LinkState => ({ kind: 'disconnected' })),
    askAgain: request('askAgain', () => outcome.value),
    ports: request('ports', () => serialPorts.value),
    find: request('find', (): LinkTarget | null => null),
    arm: request('arm', () => outcome.value),
    disarm: request('disarm', () => outcome.value),
    setMode: request('setMode', () => outcome.value),
    act: request('act', () => outcome.value) as VehicleStore['act'],
    takeoff: request('takeoff', () => outcome.value),
    testMotor: request('testMotor', () => outcome.value),
    stopMotor: request('stopMotor', () => outcome.value),
    select: request('select', () => outcome.value),
    dispose: () => undefined,
  }
}

/**
 * A calibration store whose requests are noted and answered with the test's outcome; the radio's steps are noted too, and set
 * its phase as the real ones do.
 *
 * @param request notes a request and answers it
 * @param outcome what the requests answer
 * @returns the store
 */
function testCalibration(request: Requester, outcome: TestContext['outcome']): CalibrationStore {
  const radio = shallowRef(RADIO_IDLE)
  const answered = (name: string) => request(name, () => outcome.value) as () => Promise<ControlOutcome>
  const step = (name: string, phase: typeof RADIO_IDLE.phase) => () => {
    void request(name, () => undefined)()
    radio.value = { ...radio.value, phase }
  }

  return {
    accel: shallowRef(ACCEL_IDLE), compass: shallowRef(COMPASS_IDLE), radio,
    startAccel: answered('startAccel'), nextAccel: answered('nextAccel'), cancelAccel: answered('cancelAccel'),
    level: answered('level'), simpleAccel: answered('simpleAccel'), startCompass: answered('startCompass'),
    acceptCompass: answered('acceptCompass'), cancelCompass: answered('cancelCompass'), reboot: answered('reboot'),
    startRadio: step('startRadio', 'recording'), nextRadio: step('nextRadio', 'review'),
    endRadio: saved => step('endRadio', saved ? 'saved' : 'idle')(),
    dispose: () => undefined,
  }
}

/**
 * A firmware store whose requests are noted: nothing chosen, nothing written.
 *
 * @param request notes a request and answers it
 * @param outcome what the requests answer
 * @returns the store
 */
function testFirmware(request: Requester, outcome: TestContext['outcome']): FirmwareStore {
  const state = shallowRef(FIRMWARE_IDLE)
  const chosen: FirmwareStore['chosen'] = shallowRef({ vehicle: 'Copter', platform: '', url: '', file: null })

  return {
    state, chosen, catalog: shallowRef(null), loading: shallowRef(false), releases: shallowRef([]),
    load: request('firmwareLoad', () => undefined),
    choose: what => {
      chosen.value = { ...chosen.value, ...what }

      return Promise.resolve()
    },
    busy: () => !['idle', 'done', 'failed'].includes(state.value.phase),
    flash: request('firmwareFlash', () => outcome.value),
    dfu: request('firmwareDfu', () => undefined),
    defaults: request('firmwareDefaults', () => ({ ok: true, data: new TextEncoder().encode('apj') })),
    cancel: request('firmwareCancel', () => outcome.value),
    dispose: () => undefined,
  }
}

/**
 * The tools over a backend whose requests are noted and answered with the test's outcome.
 *
 * @param request notes a request and answers it
 * @param outcome what the requests answer
 * @returns the tools
 */
function testTools(request: Requester, outcome: TestContext['outcome']): ToolsStore {
  const ask = (method: string, params?: unknown): Promise<unknown> => request(method, () => outcome.value)(params)

  return createToolsStore({ request: ask as Parameters<typeof createToolsStore>[0]['request'], on: () => () => undefined })
}

/**
 * A mission store whose requests are noted: the vehicle has one waypoint, and the outcome is the test's.
 *
 * @param request notes a request and answers it
 * @param outcome what the requests answer
 * @returns the store
 */
function testMission(request: Requester, outcome: TestContext['outcome']): MissionStore {
  const waypoint = { command: 16, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, x: 520000000, y: 210000000, z: 20, autocontinue: true }

  return {
    progress: shallowRef(null), held: shallowRef(NOT_HELD), forget: () => undefined,
    read: request('missionRead', (): MissionReadOutcome => (outcome.value.ok ? { ok: true, items: [waypoint] } : outcome.value)),
    write: request('missionWrite', () => outcome.value),
    stop: request('missionStop', () => outcome.value),
    dispose: () => undefined,
  }
}

/**
 * The app's updates: what is asked of them is noted.
 *
 * @param calls where
 * @returns the updates
 */
function testUpdates(calls: TestContext['calls']): UpdateStore {
  return { ...createUpdates(undefined), ask: param => void calls.push({ name: 'update', param }) }
}

/**
 * Files that are kept, and the file the test chooses (none at first).
 *
 * @returns the access, and what the test reads and sets
 */
function fileParts(): Pick<TestContext, 'files' | 'saved' | 'chosenFile' | 'chosenBytes' | 'chosenMany'> {
  const saved: TestContext['saved'] = []
  const chosenFile = { value: null as string | null }

  const chosenBytes: TestContext['chosenBytes'] = { value: null }

  const chosenMany: File[] = []

  return { files: testFiles(saved, chosenFile, chosenBytes, chosenMany), saved, chosenFile, chosenBytes, chosenMany }
}

/**
 * The parts of the context that start empty.
 *
 * @returns the parts
 */
function contextRefs() {
  return {
    propsOff: ref(false), pressed: ref(null), cleared: ref(0), plan: createPlanState(), areas: createAreasState(),
    patterns: createPatterns(),
  }
}

/**
 * The parts of the context that are kept in the storage.
 *
 * @param storage the storage
 * @returns the parts
 */
function storedParts(storage: SettingsStorage) {
  const preferences = createPreferences(storage)
  const tiles = createTiles({ request: () => Promise.resolve({ ok: false, code: 'UNAVAILABLE' } as never) }, preferences.settings)

  return {
    preflight: createPreflightList(storage, []), quick: createQuickState(storage), actions: createActionsLayout(storage),
    preferences, tiles,
    warnings: createWarnings(storage), points: createPoints(storage), layers: createLayers(storage),
    cameras: createOwnCameras(storage),
    shortcuts: createShortcuts(storage, false), wizard: createWizard(storage),
  }
}

/**
 * The app's screens, with nothing on them.
 *
 * @returns where the user is
 */
function testNavigation(): Navigation {
  const nothing = Object.fromEntries(SCREENS.map(name => [name, {}])) as Record<Screen, ScreenComponent>

  return navigationOf(createScreens(createMemoryHistory(), nothing))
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
  const [pushed, drafts]: [ToastInput[], string[]] = [[], []]
  const params = testParams(calls, drafts)
  const say = (key: string, words?: Record<string, unknown>) => (words === undefined ? key : `${key} ${JSON.stringify(words)}`)
  const stored: Record<string, string> = {}
  const storage = {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => {
      stored[key] = value
    },
    removeItem: () => undefined,
  }
  const paramList = createParamListState(storage)

  return {
    vehicle, params, ...testNavigation(), updates: testUpdates(calls),
    toasts: { push: toast => pushed.push(toast) }, say, calls, pushed, outcome, linkAfter, drafts,
    calibration: testCalibration(request, outcome), serialPorts, paramList, dock: createDockState(storage), stored,
    ...storedParts(storage), ...fileParts(), ...contextRefs(), arming: createArming(vehicle),
    mission: testMission(request, outcome), firmware: testFirmware(request, outcome), tools: testTools(request, outcome),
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
