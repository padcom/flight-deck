// The CubeID's update and the PX4Flow's pictures, against simulated devices.
import { crc32 } from 'node:zlib'
import type { CubeIdState, FlowImage, FlowState } from '@flight-deck/contract'
import {
  type ByteStream, DataTransmissionHandshake, EncapsulatedData, Heartbeat, MavLinkConnection, MavLinkProtocolV2, MemoryStream,
  ParamSet,
} from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { CubeId, CubeIdAnswer, CubeIdStart, cubeIdConnection } from './cubeid'
import { Flow } from './flow'
import { ToolPorts } from './ports'

/**
 * The ports, with a device at the other end.
 *
 * @param device gets the other end
 * @returns the ports
 */
function portsTo(device: (end: ByteStream) => void): ToolPorts {
  return new ToolPorts({
    link: () => ({ kind: 'disconnected' }), busy: () => false,
    open: () => {
      const [near, far] = MemoryStream.pair()
      device(far)

      return Promise.resolve(near)
    },
  })
}

const FIRMWARE = Uint8Array.from({ length: 1000 }, (_, i) => i & 255)
const WAITS = { module: 200, between: 10, silence: 150, download: 1000 }

/**
 * A CubeID.
 *
 * @param how how it is: what component it says it is, and whether it answers
 * @param how.component the component
 * @param how.answers whether it does
 * @returns its update, its states, and what it was given
 */
function cubeId({ component = 236, answers = true } = {}) {
  const got = { start: null as CubeIdStart | null, bytes: [] as number[] }
  const states: CubeIdState[] = []
  const ports = portsTo(stream => {
    const module = cubeIdConnection(stream)
    Object.assign(module.protocol, { sysid: 1, compid: component })

    const ask = (): void => {
      void module.send(Object.assign(new CubeIdAnswer(), { offset: got.bytes.length }))
    }
    const take = (piece: EncapsulatedData): void => {
      if (piece.seqnr * 252 === got.bytes.length) {
        got.bytes.push(...piece.data.slice(0, Math.min(252, FIRMWARE.length - got.bytes.length)))
        ask()
      }
    }
    module.on(({ message }) => {
      if (message instanceof CubeIdStart && answers) {
        got.start = message
        ask()
      }
      if (message instanceof EncapsulatedData) {
        take(message)
      }
    })
    void module.run()
    setTimeout(() => void module.send(new Heartbeat()), 10)
  })
  const fetch = () => Promise.resolve(new Response(FIRMWARE))

  return { update: new CubeId({ ports, tell: s => states.push(s), fetch, waits: WAITS }), states, got }
}

/**
 * Waits for the end of an update.
 *
 * @param states its states
 * @returns the last
 */
async function over(states: CubeIdState[]): Promise<CubeIdState> {
  await vi.waitFor(() => expect(['done', 'failed']).toContain(states.at(-1)?.phase))

  return states.at(-1)!
}

it('gives a CubeID the firmware it asks for', async () => {
  const { update, states, got } = cubeId()
  expect(update.start({ path: 'A', baud: 57_600 })).toEqual({ ok: true })
  expect(update.start({ path: 'A', baud: 57_600 })).toMatchObject({ ok: false })
  expect(await over(states)).toEqual({ phase: 'done', progress: 1 })
  expect(got.start).toMatchObject({ size: 1000, crc: crc32(FIRMWARE) })
  expect(got.bytes).toEqual([...FIRMWARE])
})

it('writes to no other device, and says when the CubeID is silent or it is stopped', async () => {
  const other = cubeId({ component: 1 })
  other.update.start({ path: 'A', baud: 57_600 })
  expect(await over(other.states)).toMatchObject({ phase: 'failed', reasonKey: 'cubeid.reason.none' })
  expect(other.got.start).toBeNull()
  const silent = cubeId({ answers: false })
  silent.update.start({ path: 'A', baud: 57_600 })
  expect(await over(silent.states)).toMatchObject({ reasonKey: 'cubeid.reason.silent' })
  const stopped = cubeId({ answers: false })
  stopped.update.start({ path: 'A', baud: 57_600 })
  stopped.update.stop()
  expect(await over(stopped.states)).toMatchObject({ reasonKey: 'cubeid.reason.stopped' })
})

it('takes no page for a firmware', async () => {
  const states: CubeIdState[] = []
  const page = new Response('x'.repeat(1000), { headers: { 'content-type': 'text/html' } })
  const ports = portsTo(() => undefined)
  const update = new CubeId({ ports, tell: s => states.push(s), fetch: () => Promise.resolve(page), waits: WAITS })
  update.start({ path: 'A', baud: 57_600 })
  expect(await over(states)).toMatchObject({ reasonKey: 'cubeid.reason.server' })
})

/**
 * Pictures of a PX4Flow.
 *
 * @param there whether there is one
 * @returns them, what came, and the VIDEO_ONLY it was told
 */
function flow(there = true) {
  const came = { images: [] as FlowImage[], states: [] as FlowState[], video: [] as number[] }
  const device: { conn: MavLinkConnection | null } = { conn: null }
  const ports = portsTo(stream => {
    const conn = new MavLinkConnection(stream, { protocol: new MavLinkProtocolV2(81, 50) })
    device.conn = conn
    conn.on(({ message }) => {
      if (message instanceof ParamSet) {
        came.video.push(message.paramValue)
      }
    })
    void conn.run()
    setTimeout(() => void (there && conn.send(new Heartbeat())), 5)
  })
  const sensor = new Flow(ports, { state: s => came.states.push(s), image: i => came.images.push(i) }, 100)

  return { sensor, came, device }
}

it('shows a PX4Flow\'s pictures until it is stopped', async () => {
  const { sensor, came, device } = flow()
  expect(await sensor.start({ path: 'A', baud: 115_200 })).toEqual({ ok: true })
  await vi.waitFor(() => expect(came.video).toEqual([1]))
  const { conn } = device
  const head = Object.assign(new DataTransmissionHandshake(), { size: 300, width: 20, height: 15, packets: 2, payload: 253 })
  const part = (seqnr: number, value: number) => Object.assign(new EncapsulatedData(), {
    seqnr, data: Array.from({ length: 253 }, () => value),
  })
  await conn!.send(part(0, 9))
  await conn!.send(head)
  await conn!.send(part(1, 2))
  await conn!.send(part(7, 2))
  await conn!.send(part(0, 1))
  await vi.waitFor(() => expect(came.images).toHaveLength(1))
  const pixels = [...Buffer.from(came.images[0]!.pixels, 'base64')]
  expect([came.images[0]!.width, pixels.length, pixels[252], pixels[253]]).toEqual([20, 300, 1, 2])
  await sensor.stop()
  await vi.waitFor(() => expect(came.video).toEqual([1, 0]))
  expect(came.states).toEqual([{ on: true }, { on: false }])
})

it('says when there is no PX4Flow', async () => {
  const { sensor } = flow(false)
  expect(await sensor.start({ path: 'A', baud: 115_200 })).toEqual({ ok: false, reasonKey: 'flow.reason.none' })
})
