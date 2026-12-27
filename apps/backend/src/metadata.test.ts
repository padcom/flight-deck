import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Events, type Requests } from '@flight-deck/contract'
import { createClient, portPair } from '@flight-deck/ipc'
import { MavAutopilot, MavType } from '@flight-deck/mavlink'
import { afterEach, expect, it } from 'vitest'
import { startBackend } from './backend'
import {
  LATEST_KEEP_MS, MAX_BYTES, MetadataSource, isVersion, isWhole, kindOfHeartbeat, kindOfType, releasedVersion, urlOf, versionsIn,
} from './metadata'
import { simOpener } from './sim'

const SERVER = 'https://example.test/Parameters/'
const XML = '<?xml version="1.0"?>\n<paramfile><vehicles></vehicles><libraries></libraries></paramfile>\n'
const JSON_TEXT = '{"json": {"version": 0}, "ArduCopter": {}}\n'
const COPTER_XML = `${SERVER}versioned/Copter/stable-4.6.2/apm.pdef.xml`
const COPTER_JSON = `${SERVER}ArduCopter/apm.pdef.json`
const SIM_XML = `${SERVER}versioned/Copter/stable-4.5.7/apm.pdef.xml`

const folders: string[] = []

afterEach(async () => {
  await Promise.all(folders.splice(0).map(f => rm(f, { recursive: true, force: true })))
})

/** A fake server: what it has, by address, and what it was asked. */
interface Rig {
  files: Map<string, string | number>
  asked: { url: string, agent: string }[]
  now: number
  online: boolean
  cache: string
  source: MetadataSource
}

/**
 * The answer of the fake server.
 *
 * @param r the rig
 * @param url the address asked
 * @returns its answer
 */
function answer(r: Rig, url: string): Response {
  const file = r.files.get(url) ?? 404

  return typeof file === 'number' ? new Response('<html>nope</html>', { status: file }) : new Response(file)
}

/**
 * A source over a fake server and a cache in a fresh temporary folder.
 *
 * @returns the rig
 */
async function rig(): Promise<Rig> {
  const cache = await mkdtemp(join(tmpdir(), 'flight-deck-metadata-'))
  folders.push(cache)
  const r = { files: new Map(), asked: [], now: 1_000_000, online: true, cache } as unknown as Rig
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input)
    r.asked.push({ url, agent: new Headers(init?.headers).get('user-agent') ?? '' })

    return r.online ? Promise.resolve(answer(r, url)) : Promise.reject(new TypeError('fetch failed'))
  }
  r.source = new MetadataSource({ cacheDir: cache, userAgent: 'FlightDeck/9.9.9', fetch, server: SERVER, clock: () => r.now })

  return r
}

it('names the kinds of vehicle and the server\'s files', () => {
  expect(kindOfType(MavType.QUADROTOR)).toBe('copter')
  expect(kindOfType(MavType.HELICOPTER)).toBe('copter')
  expect(kindOfType(MavType.VTOL_TILTROTOR)).toBe('plane')
  expect(kindOfType(MavType.SURFACE_BOAT)).toBe('rover')
  expect(kindOfType(MavType.SUBMARINE)).toBe('sub')
  expect(kindOfType(MavType.GCS)).toBeNull()
  const beat = { type: MavType.QUADROTOR, autopilot: MavAutopilot.ARDUPILOTMEGA, mode: 0, modeName: '', armed: false }
  expect(kindOfHeartbeat({ ...beat, systemStatus: 0, at: 0 })).toBe('copter')
  expect(kindOfHeartbeat({ ...beat, autopilot: MavAutopilot.PX4, systemStatus: 0, at: 0 })).toBeNull()
  expect(kindOfHeartbeat(null)).toBeNull()
  expect(urlOf(SERVER, 'rover', '4.5.1')).toBe(`${SERVER}versioned/Rover/stable-4.5.1/apm.pdef.xml`)
  expect(urlOf(SERVER, 'rover', null)).toBe(`${SERVER}APMrover2/apm.pdef.json`)
  expect(urlOf(SERVER, 'blimp', '4.5.1')).toBe('')
  expect(releasedVersion(0x04_06_02_FF)).toBe('4.6.2')
  expect(releasedVersion(0x04_06_02_80)).toBeNull()
  expect(releasedVersion(null)).toBeNull()
  expect(isVersion('4.6.2')).toBe(true)
  expect(isVersion('4.6')).toBe(false)
  expect(isVersion('../4.6.2')).toBe(false)
  expect(isWhole(XML, 'xml')).toBe(true)
  expect(isWhole(XML.slice(0, 40), 'xml')).toBe(false)
  expect(isWhole(JSON_TEXT, 'json')).toBe(true)
})

it('takes the exact version from the server, and keeps it for good', async () => {
  const r = await rig()
  r.files.set(COPTER_XML, XML)
  const ready = { kind: 'ready', version: '4.6.2', text: XML, format: 'xml' }
  expect(await r.source.definitions('copter', '4.6.2')).toEqual({ ...ready, source: 'versioned' })
  expect(r.asked).toEqual([{ url: COPTER_XML, agent: 'FlightDeck/9.9.9' }])
  expect((await readdir(join(r.cache, 'metadata'))).sort()).toEqual(['copter-4.6.2.xml', 'copter-4.6.2.xml.meta'])
  r.online = false
  r.now += 100 * LATEST_KEEP_MS
  expect(await r.source.definitions('copter', '4.6.2')).toEqual({ ...ready, source: 'cache' })
  expect(r.asked).toHaveLength(1)
})

it('gives the latest when the server has no file for the version, or the vehicle no released version', async () => {
  const r = await rig()
  r.files.set(COPTER_JSON, JSON_TEXT)
  const latest = { kind: 'ready', source: 'latest', version: null, text: JSON_TEXT, format: 'json' }
  expect(await r.source.definitions('copter', '4.6.9')).toEqual(latest)
  expect(r.asked.map(a => a.url)).toEqual([`${SERVER}versioned/Copter/stable-4.6.9/apm.pdef.xml`, COPTER_JSON])
  r.asked = []
  expect(await r.source.definitions('copter', null)).toEqual({ ...latest, source: 'cache' })
  expect(r.asked).toEqual([])
})

it('is none offline with nothing kept, and keeps nothing', async () => {
  const r = await rig()
  r.online = false
  expect(await r.source.definitions('plane', '4.6.2')).toEqual({ kind: 'none', reasonKey: 'metadata.unavailable' })
  expect(await readdir(join(r.cache, 'metadata'))).toEqual([])
})

it('uses the latest kept for 7 days, then asks again, and gives the stale one when the server is gone', async () => {
  const r = await rig()
  r.files.set(COPTER_JSON, JSON_TEXT)
  await r.source.definitions('copter', null)
  r.files.set(COPTER_JSON, JSON_TEXT.replace('{}', '{"A": {}}'))
  r.now += LATEST_KEEP_MS - 1
  expect(await r.source.definitions('copter', null)).toMatchObject({ source: 'cache', text: JSON_TEXT })
  r.now += 2
  expect(await r.source.definitions('copter', null)).toMatchObject({ source: 'latest', text: r.files.get(COPTER_JSON) })
  r.now += LATEST_KEEP_MS
  r.online = false
  expect(await r.source.definitions('copter', null)).toMatchObject({ source: 'cache', text: r.files.get(COPTER_JSON) })
})

it('fetches a corrupt or cut entry again', async () => {
  const r = await rig()
  r.files.set(COPTER_XML, XML)
  await r.source.definitions('copter', '4.6.2')
  const entry = join(r.cache, 'metadata', 'copter-4.6.2.xml')
  await writeFile(entry, XML.slice(0, 30))
  expect(await r.source.definitions('copter', '4.6.2')).toMatchObject({ source: 'versioned' })
  expect(await readFile(entry, 'utf8')).toBe(XML)
  await writeFile(`${entry}.meta`, 'garbage\n')
  expect(await r.source.definitions('copter', '4.6.2')).toMatchObject({ source: 'versioned' })
  expect(r.asked).toHaveLength(3)
})

it('never keeps a page that is not a definition file, nor one too big', async () => {
  const r = await rig()
  r.files.set(COPTER_XML, '<html>Service unavailable</html>')
  r.files.set(COPTER_JSON, 503)
  expect(await r.source.definitions('copter', '4.6.2')).toEqual({ kind: 'none', reasonKey: 'metadata.unavailable' })
  r.files.set(COPTER_JSON, `{"json": {}, "pad": "${'x'.repeat(MAX_BYTES)}"}`)
  expect(await r.source.definitions('copter', null)).toEqual({ kind: 'none', reasonKey: 'metadata.unavailable' })
  expect(await readdir(join(r.cache, 'metadata'))).toEqual([])
})

it('answers params.metadata for the connected vehicle, and without one says so', async () => {
  const cache = await mkdtemp(join(tmpdir(), 'flight-deck-metadata-'))
  folders.push(cache)
  const asked: string[] = []
  const fetch = (input: string | URL | Request): Promise<Response> => {
    asked.push(String(input))

    return Promise.resolve(String(input) === SIM_XML ? new Response(XML) : new Response('', { status: 404 }))
  }
  const [uiPort, backendPort] = portPair()
  startBackend(backendPort, { version: '1.2.3', platform: 'linux', arch: 'arm64' }, {
    openSim: simOpener(20), cacheDir: cache, metadata: { fetch, server: SERVER },
  })
  const client = createClient<Requests, Events>(uiPort)
  expect(await client.request('params.metadata')).toEqual({ kind: 'none', reasonKey: 'vehicle.notConnected' })
  await client.request('link.connect', { kind: 'sim' })
  // The simulator says it runs 4.5.7, an official build: its own version's definitions.
  expect(await client.request('params.metadata')).toEqual({
    kind: 'ready', source: 'versioned', version: '4.5.7', text: XML, format: 'xml',
  })
  expect(asked).toEqual([SIM_XML])
  await client.request('link.disconnect')
})

it('lists the versions Flight Deck is for, the newest first', async () => {
  const page = ['4.3.8', '4.4.0', '4.10.0', '4.6.3'].map(v => `<a href="stable-${v}/">stable-${v}/</a>`).join('\n')
  expect(versionsIn(`<a href="/Parameters/versioned/">Parent</a>${page}`)).toEqual(['4.10.0', '4.6.3', '4.4.0'])
  const r = await rig()
  r.files.set(`${SERVER}versioned/Copter/`, page)
  expect(await r.source.versions()).toEqual({ copter: ['4.10.0', '4.6.3', '4.4.0'] })
  r.online = false
  expect(await r.source.versions()).toEqual({})
})

it('keeps the definitions it is told to, for later without the server', async () => {
  const r = await rig()
  expect(await r.source.missing()).toBe(true)
  r.files.set(COPTER_JSON, JSON_TEXT).set(COPTER_XML, XML)
  expect(await r.source.keep('copter', null)).toEqual({ ok: true })
  expect(await r.source.missing()).toBe(false)
  expect(await r.source.keep('copter', '4.6.2')).toEqual({ ok: true })
  r.online = false
  expect(await r.source.keep('copter', '4.6.2')).toEqual({ ok: true })
  expect(await r.source.definitions('copter', '4.6.2')).toMatchObject({ source: 'cache', version: '4.6.2' })
  expect(await r.source.definitions('copter', '4.7.0')).toMatchObject({ source: 'cache', version: null })
})

it('says why definitions could not be kept, and leaves those there are', async () => {
  const r = await rig()
  const refused = (why: string) => ({ ok: false, reasonKey: `definitions.reason.${why}` })
  r.files.set(COPTER_JSON, JSON_TEXT)
  await r.source.keep('copter', null)
  expect(await r.source.keep('copter', '4.6.2')).toEqual(refused('noSuch'))
  expect(await r.source.keep('copter', '../../x')).toEqual(refused('noSuch'))
  expect(await r.source.keep('blimp', '4.6.2')).toEqual(refused('noSuch'))
  r.online = false
  expect(await r.source.keep('copter', null)).toEqual(refused('unreachable'))
  expect(await r.source.definitions('copter', null)).toMatchObject({ kind: 'ready' })
  const fetch = () => Promise.resolve(new Response(JSON_TEXT))
  const nowhere = new MetadataSource({ cacheDir: null, userAgent: 'x', server: SERVER, fetch })
  expect([await nowhere.missing(), await nowhere.keep('copter', null)]).toEqual([false, refused('notKept')])
})
