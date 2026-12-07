// The DroneCAN nodes, against a simulated vehicle with one on its bus.
import type { CanParam, CanState } from '@flight-deck/contract'
import { CanFrame, CommandAck, CommandLong, MavLinkConnection, MavLinkProtocolV2, MemoryStream } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { CanNodes } from './canNodes'
import { Assembler, OWN_NODE, SERVICES, framesOf, paramOf, requestFrames, transferCrc, writeRequest } from './dronecan'
import { unknownState } from './firmware.testdata'

const NODE = 42
const text = (words: string): number[] => [...new TextEncoder().encode(words)]

/**
 * A parameter as a node answers it: no default, least or most.
 *
 * @param param the parameter
 * @returns the answer
 */
function answered(param: CanParam): number[] {
  const request = [...writeRequest(param)].slice(1)
  const value = request.slice(0, request.length - param.name.length)

  return [...value, 0, 0, 0, ...text(param.name)]
}

/** The node's parameters. */
const PARAMS: CanParam[] = [
  { name: 'GPS_TYPE', kind: 'int', value: -3 },
  { name: 'RATE', kind: 'real', value: 0.5 },
  { name: 'LABEL', kind: 'text', value: 'abc' },
]

/**
 * The bytes of a request that came in frames.
 *
 * @param frames the frames
 * @returns the bytes
 */
function joined(frames: number[][]): number[] {
  const bytes = frames.flatMap(f => f.slice(0, -1))

  return frames.length > 1 ? bytes.slice(2) : bytes
}

/**
 * A node.
 *
 * @returns what it answers to a request
 */
function node() {
  const params = PARAMS.map(p => ({ ...p }))
  const saved = { count: 0 }
  const zeros = (length: number): number[] => Array.from({ length }, () => 0)
  const param = (bytes: number[]): number[] => {
    const named = params.find(p => new TextDecoder().decode(Uint8Array.from(bytes)).endsWith(p.name))
    if (named?.kind === 'real') {
      named.value = new DataView(Uint8Array.from(bytes).buffer).getFloat32(2, true)
    }

    return [named, params[bytes[0]!]].flatMap(p => (p === undefined ? [] : [answered(p)])).at(0) ?? zeros(4)
  }
  const answers: Record<number, (bytes: number[]) => number[]> = {
    [SERVICES.info.id]: () => [...zeros(7), 1, 4, ...zeros(13), 2, 0, ...zeros(17), ...text('org.example.gps')],
    [SERVICES.save.id]: () => [...zeros(5), saved.count++ & 0, 0x80],
    [SERVICES.param.id]: param,
  }
  const answer = (service: number, bytes: number[]): number[] => answers[service]!(bytes)

  return { answer, params, saved }
}

/**
 * The vehicle's bus, with the node on it.
 *
 * @param other the vehicle
 * @param device the node
 * @returns how the node says something, and hears
 */
function bus(other: MavLinkConnection, device: ReturnType<typeof node>) {
  let frames: number[][] = []
  const say = async (id: number, signature: bigint, transfer: number, payload: number[]): Promise<void> => {
    for (const { data } of framesOf(id, signature, transfer, Uint8Array.from(payload))) {
      const pad = [...data, ...new Uint8Array(8 - data.length)]
      // eslint-disable-next-line no-await-in-loop -- in their order
      await other.send(Object.assign(new CanFrame(), { id: (id | 0x80000000) >>> 0, len: data.length, data: pad }))
    }
  }
  const onFrame = (m: CanFrame): void => {
    const data = m.data.slice(0, m.len)
    frames.push(data)

    if ((data.at(-1)! & 0x40) !== 0) {
      const service = (m.id >> 16) & 255
      const { signature } = Object.values(SERVICES).find(s => s.id === service)!
      const payload = device.answer(service, joined(frames))
      frames = []
      void say((30 << 24) | (service << 16) | (OWN_NODE << 8) | 0x80 | NODE, signature, data.at(-1)! & 31, payload)
    }
  }

  return { say, onFrame }
}

/**
 * A vehicle with the node on its first bus.
 *
 * @param armed whether it is armed
 * @returns the nodes as they are followed, and what happened
 */
function vehicle(armed = false) {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  const other = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 1) })
  const device = node()
  const forwards: number[] = []
  const { say, onFrame } = bus(other, device)
  const status = (): Promise<void> => say((20 << 24) | (341 << 8) | NODE, 0n, 1, [9, 0, 0, 0, 0x40, 0, 0])
  other.on(({ message }) => {
    if (message instanceof CommandLong) {
      forwards.push(message.param1)
      void other.send(Object.assign(new CommandAck(), { command: message.command, result: 0 }))
      void status()
    }
    if (message instanceof CanFrame) {
      onFrame(message)
    }
  })
  void conn.run()
  void other.run()
  const states: CanState[] = []
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(armed) }

  return {
    nodes: new CanNodes(link, s => states.push(s), {
      between: 20, answer: 100, update: { look: 5, burst: 0, idle: 100, tries: 2 },
    }), states, forwards, device,
  }
}

it('lists the nodes, with what they are', async () => {
  const { nodes, states, forwards } = vehicle()
  expect(await nodes.start(1)).toEqual({ ok: true })
  await vi.waitFor(() => expect(states.at(-1)?.nodes[0]?.name).toBe('org.example.gps'))
  expect(states.at(-1)).toMatchObject({
    bus: 1, nodes: [{ id: NODE, uptime: 9, health: 1, mode: 0, software: '1.4', hardware: '2.0' }],
  })
  await nodes.stop()
  expect(states.at(-1)).toEqual({ bus: null, nodes: [] })
  await vi.waitFor(() => expect(forwards.at(-1)).toBe(0))
})

it('reads a node\'s parameters, sets one and has it kept', async () => {
  const { nodes, device } = vehicle()
  await nodes.start(1)
  expect(await nodes.params(NODE)).toEqual({ ok: true, params: PARAMS })
  expect(await nodes.write(NODE, [{ name: 'RATE', kind: 'real', value: 0.1 }])).toEqual({ ok: true })
  expect([device.params[1]?.value, device.saved.count]).toEqual([Math.fround(0.1), 1])
  // It keeps the integer it had: refused.
  expect(await nodes.write(NODE, [{ name: 'GPS_TYPE', kind: 'int', value: 5 }]))
    .toMatchObject({ ok: false, reasonKey: 'can.reason.refused' })
  await nodes.stop()
})

it('says when a node does not answer, and leaves an armed vehicle alone', async () => {
  const { nodes } = vehicle()
  expect(await nodes.params(NODE)).toMatchObject({ ok: false, reasonKey: 'can.reason.silent' })
  const armed = vehicle(true)
  expect(await armed.nodes.start(1)).toMatchObject({ reasonKey: 'can.reason.armed' })
  expect(await armed.nodes.write(NODE, [])).toMatchObject({ reasonKey: 'can.reason.armed' })
  expect(await armed.nodes.restart(NODE)).toMatchObject({ reasonKey: 'can.reason.armed' })
  expect(await armed.nodes.replace(NODE, Uint8Array.of(1))).toMatchObject({ reasonKey: 'can.reason.armed' })
  expect(await nodes.replace(NODE, new Uint8Array(0))).toMatchObject({ reasonKey: 'can.reason.empty' })
  expect(await nodes.replace(NODE, Uint8Array.of(1))).toMatchObject({ reasonKey: 'can.reason.off' })
  expect(armed.forwards).toEqual([])
})

it('drops a transfer whose frames or CRC are wrong', () => {
  expect(transferCrc(0n, new Uint8Array(0))).not.toBe(transferCrc(1n, new Uint8Array(0)))
  const id = (30 << 24) | (SERVICES.param.id << 16) | (OWN_NODE << 8) | 0x80 | NODE
  const frames = framesOf(id, SERVICES.param.signature, 3, Uint8Array.from({ length: 20 }, (_, i) => i))
  const all = (list: typeof frames) => {
    const assembler = new Assembler()

    return list.map(f => assembler.add(f)).at(-1)
  }
  expect(all(frames)?.payload).toHaveLength(20)
  expect(all([frames[0]!, frames[2]!, frames[3]!])).toBeNull()
  expect(all(framesOf(id, 5n, 3, new Uint8Array(20)))).toBeNull()
  expect(paramOf(Uint8Array.from([7, 1]))).toBeNull()
  expect(paramOf(Uint8Array.from([1, 1]))).toBeNull()
  expect(requestFrames(NODE, SERVICES.restart, 1, new Uint8Array(5))[0]?.id.toString(16)).toBe('1e05aaff')
})
