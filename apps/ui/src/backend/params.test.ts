// The parameter store over a backend that answers in memory: the list, the definitions read once after the download, drafts,
// writes read back or rejected, a conflict, and forgetting it all when the link drops.
import type {
  Events, MetadataResult, ParamDefault, ParamEntry, ParamSetOutcome, ParamsState, Requests,
} from '@flight-deck/contract'
import { type Handlers, type Server, createServer, portPair } from '@flight-deck/ipc'
import { statusOf } from '@flight-deck/param-metadata'
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { type Ref, ref } from 'vue'
import { createBackendClient } from './client'
import { createParamStore, listEntries, metadataOf, typeName } from './params'

const XML = `<?xml version="1.0"?>
<paramfile><vehicles><parameters name="ArduCopter">
<param humanName="Circular fence radius" name="ArduCopter:FENCE_RADIUS" documentation="r"><field name="Range">30 10000</field>
<field name="Units">m</field></param>
</parameters></vehicles><libraries></libraries></paramfile>
`

/** The vehicle's parameters at first. */
const LIST: ParamEntry[] = [
  { name: 'FENCE_RADIUS', value: 150, type: 9 },
  { name: 'FENCE_ENABLE', value: 0, type: 2 },
]

/** The requests the store makes. */
type ParamRequests = Pick<Requests,
  'params.state' | 'params.list' | 'params.download' | 'params.set' | 'params.metadata' | 'params.defaults'>

/** What the backend is asked, and what it answers. */
interface Rig {
  /** The requests, in order. */
  asked: string[]
  /** What a set answers (null: it takes the value). */
  setAnswer: { value: ParamSetOutcome | null }
  /** What the definitions are. */
  metadata: { value: MetadataResult }
  /** The defaults the vehicle sent (null: none). */
  defaults: { value: ParamDefault[] | null }
}

/**
 * The handlers of a backend with the vehicle's parameters.
 *
 * @param rig what it is asked and answers
 * @param state the list's state at first
 * @param changed sends the parameters that changed
 * @returns the handlers
 */
function handlersOf(rig: Rig, state: ParamsState, changed: (entries: ParamEntry[]) => void): Handlers<ParamRequests> {
  const note = <T>(what: string, answer: T): T => {
    rig.asked.push(what)

    return answer
  }

  return {
    'params.state': () => state,
    'params.list': () => (state.kind === 'ready' ? LIST : []),
    'params.download': () => {
      changed(LIST)

      return note('download', { kind: 'ready', count: 2, complete: true, source: 'list' })
    },
    'params.set': ({ name, value }) => note(`set ${name} ${value}`, rig.setAnswer.value ?? { ok: true, value }),
    'params.metadata': () => note('metadata', rig.metadata.value),
    'params.defaults': () => rig.defaults.value,
  }
}

/**
 * A backend with the vehicle's parameters, and the store over it.
 *
 * @param state the list's state at first
 * @param selected the selected vehicle (none: the store doesn't follow a selection)
 * @returns what the backend is asked, its server and the store
 */
function setup(state: ParamsState = { kind: 'none' }, selected?: Ref<number | null>) {
  const [ui, backend] = portPair()
  const rig: Rig = {
    asked: [],
    setAnswer: { value: null },
    metadata: { value: { kind: 'ready', source: 'versioned', version: '4.5.7', text: XML, format: 'xml' } },
    defaults: { value: null },
  }
  const events: { server?: Server<ParamRequests, Events> } = {}
  const changed = (entries: ParamEntry[]) => events.server?.emit('params.changed', entries)
  events.server = createServer<ParamRequests, Events>(backend, handlersOf(rig, state, changed))
  const store = createParamStore(createBackendClient(ui), selected)

  return { rig, server: events.server, store }
}

it('downloads the list, then reads the definitions once, and gives a field its facts and its type', async () => {
  const { rig, store } = setup()
  await flushPromises()
  expect(store.has('FENCE_RADIUS')).toBe(false)
  await store.download()
  await store.download()
  await flushPromises()
  expect(rig.asked).toEqual(['download', 'metadata', 'download'])
  expect(store.facts('FENCE_RADIUS')).toEqual({ vehicle: 150, draft: null, basis: undefined, write: 'idle' })
  expect(store.typeOf('FENCE_RADIUS')).toBe('REAL32')
  expect(store.meta('FENCE_RADIUS')).toMatchObject({ description: 'Circular fence radius', min: 30, max: 10_000 })
  expect(store.metadata.value).toMatchObject({ kind: 'ready', version: '4.5.7' })
})

it('catches up with a list that is there already', async () => {
  const { rig, store } = setup({ kind: 'ready', count: 2, complete: true, source: 'list' })
  await flushPromises()
  expect(store.has('FENCE_ENABLE')).toBe(true)
  expect(rig.asked).toEqual(['metadata'])
})

it('changes a file\'s parameters at once', async () => {
  const { store } = setup({ kind: 'none' })
  await flushPromises()
  store.openFile(LIST)
  store.draft('FENCE_RADIUS', 200)
  expect([store.ofFile.value, store.drafted(), store.values.value.get('FENCE_RADIUS')?.value]).toEqual([true, [], 200])
})

it('writes a draft and reads it back, verified; a draft is begun over the vehicle\'s value', async () => {
  const { rig, store } = setup()
  await store.download()
  store.draft('FENCE_RADIUS', 200)
  expect(store.facts('FENCE_RADIUS')).toEqual({ vehicle: 150, draft: 200, basis: 150, write: 'idle' })
  expect(store.drafted()).toEqual(['FENCE_RADIUS'])
  const writing = store.write('FENCE_RADIUS')
  expect(statusOf(store.facts('FENCE_RADIUS'))).toBe('writing')
  expect(await writing).toEqual({ ok: true, value: 200 })
  expect(store.facts('FENCE_RADIUS')).toEqual({ vehicle: 200, draft: null, basis: undefined, write: 'verified' })
  expect(rig.asked.at(-1)).toBe('set FENCE_RADIUS 200')
  expect(await store.write('FENCE_RADIUS')).toBeNull()
})

it('keeps a rejected draft with why, and writes every draft one after the other', async () => {
  const { rig, store } = setup()
  await store.download()
  rig.setAnswer.value = { ok: false, reasonKey: 'params.notSet', reasonParams: { name: 'FENCE_RADIUS', error: 'timeout' } }
  store.draft('FENCE_RADIUS', 200)
  store.draft('FENCE_ENABLE', 1)
  await store.writeAll()
  expect(rig.asked.slice(-2)).toEqual(['set FENCE_ENABLE 1', 'set FENCE_RADIUS 200'])
  expect(statusOf(store.facts('FENCE_RADIUS'))).toBe('rejected')
  expect(store.rejection('FENCE_RADIUS')).toEqual({ key: 'params.notSet', params: { name: 'FENCE_RADIUS', error: 'timeout' } })
  expect(store.facts('FENCE_RADIUS').draft).toBe(200)
})

it('says a conflict when the vehicle changes a parameter under a draft, and settles it', async () => {
  const { server, store } = setup()
  await store.download()
  store.draft('FENCE_RADIUS', 200)
  server.emit('params.changed', [{ name: 'FENCE_RADIUS', value: 300, type: 9 }])
  await flushPromises()
  expect(statusOf(store.facts('FENCE_RADIUS'))).toBe('conflict')
  store.settle('FENCE_RADIUS', 'keep')
  expect(store.facts('FENCE_RADIUS')).toEqual({ vehicle: 300, draft: 200, basis: 300, write: 'idle' })
  store.settle('FENCE_RADIUS', 'take')
  expect(store.facts('FENCE_RADIUS')).toEqual({ vehicle: 300, draft: null, basis: undefined, write: 'idle' })
})

it('forgets the parameters, the drafts and the definitions when the link drops, and reads them again next time', async () => {
  const { rig, server, store } = setup()
  await store.download()
  store.draft('FENCE_RADIUS', 200)
  server.emit('link.state', { kind: 'disconnected' })
  await flushPromises()
  expect([store.has('FENCE_RADIUS'), store.drafted(), store.metadata.value.kind]).toEqual([false, [], 'none'])
  await store.download()
  expect(rig.asked.filter(a => a === 'metadata')).toHaveLength(2)
})

it('works without definitions, and says why there are none', async () => {
  const { rig, store } = setup()
  rig.metadata.value = { kind: 'none', reasonKey: 'metadata.unavailable' }
  await store.download()
  expect(store.metadata.value).toEqual({ kind: 'missing', reasonKey: 'metadata.unavailable' })
  expect(store.meta('FENCE_RADIUS')).toBeUndefined()
  expect(metadataOf({ kind: 'ready', source: 'latest', version: null, text: '{}', format: 'json' }))
    .toEqual({ kind: 'missing', reasonKey: 'setup.metadata.unreadable', problem: 'notMetadata' })
})

it('names the parameter types', () => {
  expect([1, 6, 9, 0, 42].map(typeName)).toEqual(['UINT8', 'INT32', 'REAL32', undefined, undefined])
})

it('gives the parameter list its entries, with the types by name', () => {
  const values = new Map([['A', { name: 'A', value: 1, type: 2 }], ['B', { name: 'B', value: 0.5, type: 42 }]])
  expect(listEntries(values)).toEqual([{ name: 'A', value: 1, type: 'INT8' }, { name: 'B', value: 0.5, type: 'REAL32' }])
})

it('keeps the values of a complete download as the initial values, until the list is downloaded again or forgotten', async () => {
  const { server, store } = setup()
  await flushPromises()
  expect(store.initial.value).toBeNull()
  await store.download()
  expect(store.initial.value?.values).toEqual(new Map([['FENCE_RADIUS', 150], ['FENCE_ENABLE', 0]]))
  store.draft('FENCE_RADIUS', 200)
  await store.writeAll()
  expect(store.initial.value?.values.get('FENCE_RADIUS')).toBe(150)
  server.emit('params.state', { kind: 'downloading', received: 0, total: 2, method: null })
  server.emit('params.state', { kind: 'ready', count: 2, complete: true, source: 'list' })
  await flushPromises()
  expect(store.initial.value?.values.get('FENCE_RADIUS')).toBe(200)
  server.emit('link.state', { kind: 'disconnected' })
  await flushPromises()
  expect(store.initial.value).toBeNull()
})

it('takes no initial values from an incomplete download', async () => {
  const { server, store } = setup()
  await flushPromises()
  server.emit('params.state', { kind: 'ready', count: 2, complete: false, source: 'list' })
  await flushPromises()
  expect(store.initial.value).toBeNull()
})

it('drops a draft, and what was said of its write', async () => {
  const { rig, store } = setup()
  await store.download()
  rig.setAnswer.value = { ok: false, reasonKey: 'params.notSet' }
  store.draft('FENCE_RADIUS', 200)
  await store.writeAll()
  store.discard('FENCE_RADIUS')
  expect(store.facts('FENCE_RADIUS')).toEqual({ vehicle: 150, draft: null, basis: undefined, write: 'idle' })
  expect(store.rejection('FENCE_RADIUS')).toBeUndefined()
})

it('reads the firmware defaults with the list, when the vehicle sent them, and forgets them with the link', async () => {
  const { rig, server, store } = setup()
  await store.download()
  expect(store.defaults.value).toBeNull()
  rig.defaults.value = [{ name: 'FENCE_ENABLE', value: 0 }, { name: 'FENCE_RADIUS', value: 300 }]
  await store.download()
  expect(store.defaults.value).toEqual(new Map([['FENCE_ENABLE', 0], ['FENCE_RADIUS', 300]]))
  server.emit('link.state', { kind: 'disconnected' })
  await flushPromises()
  expect(store.defaults.value).toBeNull()
})

it('forgets the drafts and reads the parameters again when another vehicle is selected', async () => {
  const selected = ref<number | null>(1)
  const { rig, store } = setup({ kind: 'ready', count: 2, complete: true, source: 'list' }, selected)
  await flushPromises()
  store.draft('FENCE_RADIUS', 200)
  selected.value = 2
  await flushPromises()
  expect([store.has('FENCE_RADIUS'), store.drafted()]).toEqual([true, []])
  expect(rig.asked).toEqual(['metadata', 'metadata'])
  selected.value = null
  await flushPromises()
  expect(store.has('FENCE_RADIUS')).toBe(true)
})
