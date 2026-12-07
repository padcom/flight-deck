// The heights of the ground a vehicle asks for.
import { MavLinkConnection, MavLinkProtocolV2, MemoryStream, TerrainData, TerrainRequest } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { TerrainAnswers, blocksOf, placesOf } from './terrainAnswers'

const GRID = { lat: 520_000_000, lon: 210_000_000, gridSpacing: 100 }

/**
 * A vehicle that asks for heights.
 *
 * @param height the height at a place
 * @returns what asks, what it was sent, and how often heights were looked up
 */
function rig(height: (lat: number) => number | null) {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  const vehicle = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 1) })
  const sent: TerrainData[] = []
  vehicle.on(({ message }) => message instanceof TerrainData && sent.push(message))
  void conn.run()
  void vehicle.run()
  const heights = vi.fn((places: readonly { lat: number }[]) => Promise.resolve(places.map(({ lat }) => height(lat))))
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }) }
  new TerrainAnswers(link, { heights }, 0).follow()

  return { sent, heights, ask: (mask: bigint) => vehicle.send(Object.assign(new TerrainRequest(), { ...GRID, mask })) }
}

it('finds the blocks and their places', () => {
  expect(blocksOf(0b1001n)).toEqual([0, 3])
  expect(blocksOf((1n << 64n) - 1n)).toHaveLength(56)
  const places = placesOf(GRID, 9)
  expect(places).toHaveLength(16)
  // (the second row and column of blocks: 400 m north and 400 m east; then 100 m east, and 100 m north after four)
  expect((places[0]!.lat - 52) * 111_319).toBeCloseTo(400, 0)
  expect((places[0]!.lon - 21) * 111_319 * Math.cos(52 * Math.PI / 180)).toBeCloseTo(400, -1)
  expect(places[1]!.lat).toBe(places[0]!.lat)
  expect(places[1]!.lon).toBeGreaterThan(places[0]!.lon)
  expect((places[4]!.lat - places[0]!.lat) * 111_319).toBeCloseTo(100, 0)
})

it('sends the blocks asked for', async () => {
  const { sent, ask } = rig(() => 123.4)
  await ask(0b101n)
  await vi.waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toMatchObject({ ...GRID, gridbit: 2 })
  expect(Array.from(sent[1]!.data)).toEqual(Array.from({ length: 16 }, () => 123))
})

it('leaves out a block not wholly known, and rests when none is', async () => {
  // (block 0 is partly south of the place, block 8 wholly north of it)
  const some = rig(lat => (lat > 52.0015 ? 5 : null))
  await some.ask(0b100000001n)
  await vi.waitFor(() => expect(some.sent.map(({ gridbit }) => gridbit)).toEqual([8]))
  const none = rig(() => null)
  await none.ask(0b1n)
  await vi.waitFor(() => expect(none.heights).toHaveBeenCalledTimes(1))
  await none.ask(0b1n)
  await new Promise(resolve => {
    setTimeout(resolve, 30)
  })
  expect(none.heights).toHaveBeenCalledTimes(1)
})
