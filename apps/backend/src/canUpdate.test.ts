// Replacing a DroneCAN node's firmware, against a simulated bootloader.
import { expect, it } from 'vitest'
import { CanUpdate } from './canUpdate'
import { Assembler, type Frame, OWN_NODE, SERVICES, type Transfer, transferCrc } from './dronecan'

const NODE = 42
const WAITS = { look: 2, burst: 0, idle: 100, tries: 5 }
const FIRMWARE = Uint8Array.from({ length: 1000 }, (_, i) => i & 255)

/**
 * The bytes of an answer's frames, its CRC checked.
 *
 * @param frames the frames
 * @returns the bytes, after the error
 */
function pieceOf(frames: Frame[]): number[] {
  const bytes = frames.flatMap(({ data }) => [...data.slice(0, -1)])
  const said = frames.length > 1 ? bytes.slice(2) : bytes
  if (frames.length > 1) {
    expect(bytes[0]! | (bytes[1]! << 8)).toBe(transferCrc(SERVICES.read.signature, Uint8Array.from(said)))
  }

  return said.slice(2)
}

/**
 * A node whose bootloader reads a firmware.
 *
 * @param data the firmware
 * @param mode what it does once it has it
 * @param answer what it answers when told to begin
 * @returns the replacing, what it read, and how far it was told to be
 */
function rig(data: Uint8Array, mode: number, answer: Uint8Array | null = Uint8Array.of(0)) {
  const got: number[] = []
  const told: number[] = []
  const heard: { take: (transfer: Transfer) => void } = { take: () => undefined }
  let frames: Frame[] = []
  const say = (kind: Transfer['kind'], service: number, payload: number[]): void => (
    heard.take({ kind, source: NODE, service, transfer: 3, payload: Uint8Array.from(payload) }))
  const status = (now: number): void => say('status', 0, [0, 0, 0, 0, now << 3, 0, 0])
  const read = (): void => say('request', SERVICES.read.id, [got.length & 255, got.length >> 8, 0, 0, 0, 0x66])
  const send = (some: Frame[]): Promise<void> => {
    frames.push(...some)

    if ((some.at(-1)!.data.at(-1)! & 0x40) !== 0) {
      const piece = pieceOf(frames)
      frames = []
      got.push(...piece)
      setTimeout(piece.length < 256 ? () => status(mode) : read)
    }

    return Promise.resolve()
  }
  const ask = (): Promise<Uint8Array | null> => {
    setTimeout(answer?.[0] === 0 ? read : () => undefined)

    return Promise.resolve(answer)
  }
  const update = new CanUpdate({ node: NODE, data, ask, send, alive: () => true, tell: done => told.push(done), waits: WAITS })
  heard.take = transfer => update.hear(transfer)

  return { update, got, told }
}

it.each([1000, 1024, 5])('gives a node a firmware of %i bytes, whole and in order', async length => {
  const data = Uint8Array.from({ length }, (_, i) => FIRMWARE[i % 1000]!)
  const { update, got, told } = rig(data, 0)
  expect(await update.run()).toEqual({ ok: true })
  expect(got).toEqual([...data])
  expect(told.at(-1)).toBe(1)
})

it('says when the node does not accept it, refuses, is silent, or stops', async () => {
  const why = (mode: number, answer?: Uint8Array | null) => rig(FIRMWARE, mode, answer).update.run()
  expect(await why(2)).toMatchObject({ reasonKey: 'can.reason.rejected' })
  expect(await why(3)).toMatchObject({ reasonKey: 'can.reason.stalled' })
  expect(await why(0, Uint8Array.of(1))).toMatchObject({ reasonKey: 'can.reason.notTaken' })
  expect(await why(0, null)).toMatchObject({ reasonKey: 'can.reason.silent' })
})

it('hears a request for a piece among the frames of a bus', () => {
  const id = (30 << 24) | (SERVICES.read.id << 16) | 0x8000 | (OWN_NODE << 8) | 0x80 | NODE
  expect(new Assembler().add({ id, data: Uint8Array.of(0, 1, 0, 0, 0, 0x66, 0xC5) })).toMatchObject({
    kind: 'request', source: NODE, service: 48, transfer: 5,
  })
})
