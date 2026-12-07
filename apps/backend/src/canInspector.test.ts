// What is said on a CAN bus, SLCAN adapters, and updates of nodes.
import type { CanLog, CanMessage, CanState, ControlOutcome } from '@flight-deck/contract'
import { MemoryStream } from '@flight-deck/mavlink'
import { afterEach, expect, it, vi } from 'vitest'
import { CanInspector } from './canInspector'
import { CanNodes } from './canNodes'
import { CanUpdates } from './canUpdates'
import { framesOf } from './dronecan'
import { half, linesOf, readMessage } from './dsdl'
import { unknownState } from './firmware.testdata'
import { SlcanReader, slcanLine } from './slcan'

const text = (words: string): number[] => [...new TextEncoder().encode(words)]

afterEach(() => vi.useRealTimers())

it('understands messages by their definitions', () => {
  // uavcan.equipment.air_data.StaticPressure: float32, float16.
  const pressure = [...new Uint8Array(new Float32Array([101_325]).buffer), 0x00, 0x3C]
  expect(linesOf(readMessage(1028, Uint8Array.from(pressure))!)).toEqual([
    ['static_pressure', '101325'], ['static_pressure_variance', '1'],
  ])
  // uavcan.protocol.NodeStatus: numbers of 2 and 3 bits in one byte.
  expect(readMessage(341, Uint8Array.of(9, 0, 0, 0, 0b0101_0000, 1, 2)))
    .toEqual({ uptime_sec: 9, health: 1, mode: 2, sub_mode: 0, vendor_specific_status_code: 513 })
  // uavcan.equipment.esc.RawCommand ends in a list of numbers of 14 bits, whose length is not said.
  expect(readMessage(1030, Uint8Array.of(0xFF, 0x7C, 0x04, 0x00))).toEqual({ cmd: [8191, 1] })
  expect([readMessage(60_000, new Uint8Array(8)), readMessage(341, new Uint8Array(2))]).toEqual([null, null])
  expect([half(0x3C00), half(0xC000), half(0x7C00), half(0x0001)]).toEqual([1, -2, Infinity, 2 ** -24])
})

it('tells what is said, how often, and what nodes log', async () => {
  vi.useFakeTimers()
  const told: CanMessage[][] = []
  const logs: CanLog[] = []
  const inspector = new CanInspector({ messages: list => told.push(list), log: log => logs.push(log) }, 1000)
  inspector.look(true)
  const log = Uint8Array.from([(2 << 5) | 3, ...text('gps'), ...text('No satellites in sight')])
  framesOf((16_383 << 8) | 42, 1n, 3, log).forEach(frame => inspector.hear(frame))
  inspector.hear({ id: (60_000 << 8) | 42, data: Uint8Array.of(1, 0xAB, 0xC0) })
  inspector.hear({ id: (60_000 << 8) | 42, data: Uint8Array.of(1, 0x20) })
  expect(logs).toEqual([{ node: 42, level: 2, source: 'gps', text: 'No satellites in sight' }])
  await vi.advanceTimersByTimeAsync(2000)
  expect(told[0]!.map(m => [m.name, m.count, m.rate])).toEqual([['60000', 1, 1], ['uavcan.protocol.debug.LogMessage', 1, 1]])
  expect([told[0]![0]!.fields, told[1]![0]!.rate]).toEqual([[['', '01 ab']], 0])
  inspector.look(false)
})

it('speaks with an adapter', () => {
  const frame = { id: 0x1401552A, data: Uint8Array.of(1, 0xAB) }
  expect(slcanLine(frame)).toBe('T1401552A201AB\r')
  const reader = new SlcanReader()
  expect(reader.push(new TextEncoder().encode('\rz\rT1401552A2'))).toEqual([])
  expect(reader.push(new TextEncoder().encode('01AB\rT1401552A201\rt1230\r'))).toEqual([frame])
})

it('follows the bus of an adapter, also without a vehicle', async () => {
  const [stream, end] = MemoryStream.pair()
  const states: CanState[] = []
  const open = () => Promise.resolve({ ok: true as const, stream, release: () => stream.close() })
  const link = { connection: () => null, vehicle: () => ({ ...unknownState(), heartbeat: null }) }
  const nodes = new CanNodes(link, s => states.push(s), undefined, { ports: { open } })
  expect(await nodes.start(1)).toMatchObject({ ok: false })
  expect(await nodes.start(1, { path: 'A', baud: 115_200 })).toEqual({ ok: true })
  expect(new TextDecoder().decode((await end.read())!)).toBe('C\rS8\rO\r')
  await end.write(new TextEncoder().encode(slcanLine({ id: (341 << 8) | 42, data: Uint8Array.of(9, 0, 0, 0, 0, 0, 0, 0xC1) })))
  await vi.waitFor(() => expect(states.at(-1)?.nodes[0]).toMatchObject({ id: 42, uptime: 9 }))
  await nodes.stop()
  expect(states.at(-1)?.bus).toBeNull()
})

it('updates a node by ArduPilot\'s firmware for it, and tells how that went', async () => {
  const told: ControlOutcome[] = []
  const replace = vi.fn(() => Promise.resolve({ ok: true as const }))
  const peripheral = vi.fn((name: string) => Promise.resolve(name === 'org.ardupilot.X' ? Uint8Array.of(1) : null))
  const names: Record<number, string> = { 1: 'org.ardupilot.X', 2: 'other' }
  const updates = new CanUpdates({ nameOf: id => names[id]!, replace }, { peripheral }, outcome => told.push(outcome))
  expect(updates.online(1)).toEqual({ ok: true })
  await vi.waitFor(() => expect(told).toEqual([{ ok: true }]))
  updates.online(2)
  await vi.waitFor(() => expect(told[1]).toMatchObject({ reasonKey: 'can.reason.noFirmware' }))
  updates.file(2, Uint8Array.of(2))
  await vi.waitFor(() => expect(replace.mock.calls).toEqual([[1, Uint8Array.of(1)], [2, Uint8Array.of(2)]]))
})
