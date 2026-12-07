// Recordings: made of a link, listed, and played.
import type { ReplayState } from '@flight-deck/contract'
import { Heartbeat, MavLinkConnection, MemoryStream, TlogWriter } from '@flight-deck/mavlink'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Recordings } from './recordings'
import { Replay } from './replay'

/**
 * A recording of heartbeats, ten a second.
 *
 * @returns its bytes
 */
function recording(): Uint8Array {
  const w = new TlogWriter()
  Array.from({ length: 11 }, (_, i) => w.addMessage(1.7e15 + i * 1e5, Object.assign(new Heartbeat(), { customMode: i }), i))

  return w.bytes()
}

it('plays a recording, goes to a place, and pauses', async () => {
  const states: (ReplayState | null)[] = []
  const replay = new Replay(state => states.push(state))
  expect(replay.play(1)).toMatchObject({ reasonKey: 'replay.reason.none' })
  expect(await replay.load('a.tlog', new Uint8Array(50))).toMatchObject({ ok: false })
  expect(await replay.load('a.tlog', recording())).toEqual({ ok: true })
  const conn = new MavLinkConnection(await replay.open())
  const heard: number[] = []
  conn.on(({ message }) => heard.push((message as Heartbeat).customMode))
  void conn.run()
  replay.play(50)
  await vi.waitFor(() => expect(heard.at(-1)).toBe(10))
  replay.play(0)
  replay.seek(0.5)
  expect(states.at(-1)).toEqual({ name: 'a.tlog', position: 0.5, duration: 1, speed: 0 })
  replay.play(50)
  await vi.waitFor(() => expect(heard.slice(11)).toEqual([5, 6, 7, 8, 9, 10]))
  await conn.close()
  expect(states.at(-1)).toBeNull()
})

it('records the links to vehicles, and reads the recordings', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'recordings-'))
  const recordings = new Recordings(folder)
  const [near, far] = MemoryStream.pair()
  const open = recordings.recorded(() => Promise.resolve(near))
  expect(await open({ kind: 'sim' })).toBe(near)
  const stream = await open({ kind: 'udp', port: 1 })
  await far.write(recording().slice(8, 8 + 21))
  await stream.read()
  stream.close()
  await vi.waitFor(async () => expect((await recordings.list())[0]?.size).toBeGreaterThan(20))
  const { name } = (await recordings.list())[0]!
  expect(await recordings.read(name)).toMatchObject({ ok: true })
  expect((await recordings.list())[0]).toMatchObject({ vehicle: expect.any(Number) as number, seconds: 0 })
  expect(await recordings.read('../x.tlog')).toMatchObject({ ok: false })
  await rm(folder, { recursive: true })
})
