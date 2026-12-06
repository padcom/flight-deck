// Several vehicles on one link (the simulator's fleet): each followed, one selected, requests acting on the selected one unless
// they name one, the parameters' events of the selected one only, and the frame path with a slot per vehicle.
import type { LinkState, ParamsState, VehicleList } from '@flight-deck/contract'
import {
  Attitude, Heartbeat, MavAutopilot, MavLinkConnection, MavLinkProtocolV2, MavLinkRouter, MavType, MemoryStream,
} from '@flight-deck/mavlink'
import { SimulatedAutopilot } from '@flight-deck/sim'
import { FrameReader } from '@flight-deck/telemetry'
import { expect, it } from 'vitest'
import { VehicleLink } from './link'
import { simOpener } from './sim'

const pause = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms)
})

/** What the link said. */
interface Heard {
  states: LinkState[]
  lists: VehicleList[]
  systems: Set<number>
  params: ParamsState[]
  frames: FrameReader
}

/**
 * A link to the simulator, and what it said.
 *
 * @param options how it works besides the simulator ticking every 20 ms
 * @returns both
 */
function simLink(options: ConstructorParameters<typeof VehicleLink>[2] = {}): { link: VehicleLink, heard: Heard } {
  const heard: Heard = { states: [], lists: [], systems: new Set(), params: [], frames: new FrameReader() }
  const link = new VehicleLink(simOpener(20), {
    state: s => heard.states.push(s),
    vehicle: (_, system) => heard.systems.add(system),
    message: () => undefined,
    vehicles: list => heard.lists.push(list),
    frame: frame => heard.frames.take(frame),
    params: { state: s => heard.params.push(s), changed: () => undefined },
  }, options)

  return { link, heard }
}

it('follows every vehicle on the link, and selects the first', async () => {
  const { link, heard } = simLink()
  expect(await link.connect({ kind: 'sim', vehicles: 3 })).toMatchObject({ kind: 'connected', system: 1 })
  await pause(300)
  expect(link.vehicles()).toEqual({
    selected: 1,
    vehicles: [1, 2, 3].map(system => ({ system, type: 2, lost: false })),
  })
  expect([...heard.systems].sort()).toEqual([1, 2, 3])
  const [first, third] = [link.vehicle(1).position!, link.vehicle(3).position!]
  expect(third.lon).toBeGreaterThan(first.lon)
  await link.disconnect()
  expect(heard.lists.at(-1)).toEqual({ selected: null, vehicles: [] })
})

it('acts on the selected vehicle unless told another, and selects only a vehicle it heard', async () => {
  const { link, heard } = simLink()
  await link.connect({ kind: 'sim', vehicles: 3 })
  await pause(100)
  expect(await link.control(c => c.setMode(4), 2)).toEqual({ ok: true })
  await pause(100)
  expect([1, 2, 3].map(s => link.vehicle(s).heartbeat!.modeName)).toEqual(['LOITER', 'GUIDED', 'LOITER'])

  expect(link.select(3)).toEqual({ ok: true })
  expect(heard.states.at(-1)).toEqual({ kind: 'connected', target: { kind: 'sim', vehicles: 3 }, system: 3 })
  expect(heard.lists.at(-1)).toMatchObject({ selected: 3 })
  expect(link.vehicle()).toBe(link.vehicle(3))
  expect(link.select(9)).toEqual({ ok: false, reasonKey: 'vehicle.unknown', reasonParams: { system: 9 } })
  await link.disconnect()
})

it('tells the parameters of the selected vehicle only, and keeps each vehicle\'s', async () => {
  const { link, heard } = simLink()
  await link.connect({ kind: 'sim', vehicles: 2 })
  await pause(100)
  await link.params(2)!.download()
  expect(heard.params).toEqual([])
  expect(link.params(2)!.state()).toMatchObject({ kind: 'ready' })
  expect(link.params(1)!.state()).toEqual({ kind: 'none' })
  link.select(2)
  await link.params()!.set('RTL_ALT', 2500)
  expect(link.params(2)!.list().find(p => p.name === 'RTL_ALT')?.value).toBe(2500)
  await link.disconnect()
})

it('writes every vehicle\'s attitude, position and HUD to the frame, and asks each for ATTITUDE at 50 Hz', async () => {
  const { link, heard } = simLink()
  await link.connect({ kind: 'sim', vehicles: 4 })
  await pause(400)
  expect(heard.frames.systems().sort()).toEqual([1, 2, 3, 4])
  const frame = heard.frames.vehicle(4)!
  expect(frame.attitude?.roll).toEqual(expect.any(Number))
  expect(frame.position?.lon).toBeCloseTo(link.vehicle(4).position!.lon, 6)
  expect(frame.hud?.groundspeed).toEqual(expect.any(Number))
  const before = frame.seq
  await pause(200)
  // 50 Hz of ATTITUDE alone is 10 writes in 200 ms; the position and the HUD come at the 20 ms tick too.
  expect(heard.frames.vehicle(4)!.seq - before).toBeGreaterThan(10)
  await link.disconnect()
  expect(heard.frames.systems()).toEqual([])
})

it('says the selected vehicle is lost while another is still heard, and not another\'s', async () => {
  const router = new MavLinkRouter()
  const sims = [1, 2].map(system => {
    const [ours, theirs] = MemoryStream.pair()
    router.addLink(ours)
    const sim = new SimulatedAutopilot(theirs, undefined, system)
    sim.start(20)

    return sim
  })
  const link = new VehicleLink(() => Promise.resolve(router), {
    state: () => undefined, vehicle: () => undefined, message: () => undefined,
  }, { lostAfterMs: 100, watchEveryMs: 20 })
  await link.connect({ kind: 'udp', port: 1 })
  await pause(60)
  sims[1]!.stop()
  await pause(200)
  expect(`${link.state().kind} ${link.vehicles().vehicles.map(v => `${v.system}:${v.lost}`).join(',')}`)
    .toBe('connected 1:false,2:true')
  link.select(2)
  expect(link.state()).toMatchObject({ kind: 'lost', system: 2 })
  await link.disconnect()
  sims[0]!.stop()
})

it('takes neither a ground station nor a component that isn\'t an autopilot for a vehicle', async () => {
  const router = new MavLinkRouter()
  const [ours, theirs] = MemoryStream.pair()
  router.addLink(ours)
  const sim = new SimulatedAutopilot(theirs)
  sim.start(20)
  const others = [[200, MavType.GCS, MavAutopilot.INVALID], [3, MavType.ONBOARD_CONTROLLER, MavAutopilot.INVALID]].map(
    ([system, type, autopilot]) => {
      const [a, b] = MemoryStream.pair()
      router.addLink(a)
      const conn = new MavLinkConnection(b, { protocol: new MavLinkProtocolV2(system, 1) })
      void conn.run()

      return setInterval(() => void conn.send(Object.assign(new Heartbeat(), { type, autopilot })), 20)
    },
  )
  const link = new VehicleLink(() => Promise.resolve(router), {
    state: () => undefined, vehicle: () => undefined, message: () => undefined,
  }, { attitudeHz: 0 })
  await link.connect({ kind: 'udp', port: 1 })
  await pause(100)
  expect(link.vehicles().vehicles.map(v => v.system)).toEqual([1])
  // Without a rate of its own, ATTITUDE comes with the other streams, at STATE_HZ.
  expect(sim.intervals.get(Attitude.MSG_ID)).toBe(100)
  // Another rate is asked for at once, and limited.
  expect(link.setRates({ all: 500, attitude: 20 })).toEqual({ all: 50, attitude: 20 })
  await pause(60)
  expect(sim.intervals.get(Attitude.MSG_ID)).toBe(50)
  await link.disconnect()
  others.forEach(timer => clearInterval(timer))
  sim.stop()
})
