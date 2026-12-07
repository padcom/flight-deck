// The mission requests against the simulator (packages/sim's simmission.ts holds a mission as ArduPilot does).
import type { Events, MissionItem, MissionProgress, Requests } from '@flight-deck/contract'
import { type Client, createClient, portPair } from '@flight-deck/ipc'
import { MavMissionResult, MavMissionType, MemoryStream } from '@flight-deck/mavlink'
import { SimulatedAutopilot } from '@flight-deck/sim'
import { expect, it } from 'vitest'
import { startBackend } from './backend'

/** A backend over a simulator the test reaches, and what the UI heard. */
interface Rig {
  /** The UI's client. */
  client: Client<Requests, Events>
  /** The simulator. */
  sim: SimulatedAutopilot
  /** The progress events. */
  progress: MissionProgress[]
}

/**
 * A backend connected to a simulator.
 *
 * @returns the rig
 */
async function rig(): Promise<Rig> {
  const [uiPort, backendPort] = portPair()
  const [ours, theirs] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(theirs)
  sim.start(20)
  startBackend(backendPort, { version: '0', platform: 'test', arch: 'test' }, {
    openSim: () => Promise.resolve(ours), mission: { timeoutMs: 50, retries: 1 },
  })
  const client = createClient<Requests, Events>(uiPort)
  const progress: MissionProgress[] = []
  client.on('mission.progress', p => progress.push(p))
  await client.request('link.connect', { kind: 'sim' })

  return { client, sim, progress }
}

const BASE = { p1: 0, p2: 0, p3: 0, p4: 0, autocontinue: true }
const ITEMS: MissionItem[] = [
  { ...BASE, command: 22, frame: 3, p4: null, x: 0, y: 0, z: 10 },
  { ...BASE, command: 16, frame: 3, p1: 2, x: 522297000, y: 210122000, z: 20.5 },
  { ...BASE, command: 177, frame: 2, p1: 2, p2: -1, x: 0, y: 0, z: 0 },
]

it('writes a mission, which the vehicle then holds after its home, and reads it', async () => {
  const { client, sim, progress } = await rig()
  expect(await client.request('mission.write', { items: ITEMS })).toEqual({ ok: true })
  expect(sim.missions.held(MavMissionType.MISSION).map(entry => entry.command)).toEqual([16, 22, 16, 177])
  expect(await client.request('mission.read')).toEqual({ ok: true, items: ITEMS })
  expect(new Set(progress.map(p => p.stage))).toEqual(new Set(['write', 'verify', 'read']))
  expect(progress.at(-1)).toMatchObject({ done: 4, total: 4 })
})

it('stops a transfer', async () => {
  const { client } = await rig()
  const writing = client.request('mission.write', { items: Array.from({ length: 200 }, () => ITEMS[1]!) })
  await client.request('mission.stop')
  expect(await writing).toEqual({ ok: false, reasonKey: 'mission.stopped' })
  expect(await client.request('mission.write', { items: ITEMS })).toEqual({ ok: true })
})

it('reads no items from a vehicle without a mission', async () => {
  const { client } = await rig()
  expect(await client.request('mission.read')).toEqual({ ok: true, items: [] })
})

it('says which item the vehicle holds otherwise than it was written', async () => {
  const { client, sim } = await rig()
  const held = sim.missions.held.bind(sim.missions)
  sim.missions.held = type => {
    const items = held(type)
    if (items.length === 4 && sim.missions.uploads > 0) {
      items[2]!.z = 120
    }

    return items
  }
  expect(await client.request('mission.write', { items: ITEMS }))
    .toEqual({ ok: false, reasonKey: 'mission.differs', reasonParams: { number: 2 } })
})

it('says why the vehicle refused, and that it did not answer', async () => {
  const { client, sim } = await rig()
  sim.missions.refuse = MavMissionResult.NO_SPACE
  expect(await client.request('mission.write', { items: ITEMS }))
    .toMatchObject({ ok: false, reasonKey: 'mission.refused', reasonParams: { result: 'NO_SPACE' } })
  sim.missions.deaf = true
  expect(await client.request('mission.read')).toMatchObject({ ok: false, reasonKey: 'mission.failed' })
})

it('does one transfer at a time, and none without a vehicle', async () => {
  const { client } = await rig()
  const first = client.request('mission.read')
  expect(await client.request('mission.write', { items: ITEMS })).toEqual({ ok: false, reasonKey: 'mission.busy' })
  expect(await first).toMatchObject({ ok: true })
  await client.request('link.disconnect')
  expect(await client.request('mission.read')).toEqual({ ok: false, reasonKey: 'vehicle.notConnected' })
})

it('clears what the vehicle holds when there is nothing to write', async () => {
  const { client, sim } = await rig()
  await client.request('mission.write', { items: ITEMS })
  expect(await client.request('mission.write', { items: [] })).toEqual({ ok: true })
  expect(sim.missions.held(MavMissionType.MISSION).length).toBeLessThanOrEqual(1)
  const at = { ...BASE, command: 5100, frame: 3, x: 522297000, y: 210122000, z: 20 }
  await client.request('mission.write', { items: [at], kind: 'rally' })
  expect(await client.request('mission.write', { items: [], kind: 'rally' })).toEqual({ ok: true })
  expect(sim.missions.held(MavMissionType.RALLY)).toEqual([])
})
